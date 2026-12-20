import {
  createSearchSession,
  preparePlayback,
  takePlayback,
} from '@/lib/playback-handoff';
import type { SearchResult } from '@/lib/types';

const movie: SearchResult = {
  title: 'A B',
  year: '2025',
  source: 'a',
  source_name: 'A',
  id: '1',
  poster: '',
  episodes: ['a.m3u8'],
  episodes_titles: ['1'],
};
const other = { ...movie, source: 'b', episodes: ['b.m3u8'] };
const url = '/play?title=A%20B&year=2025&stype=movie&stitle=A&prefer=true';
const params = (route = url) => new URL(route, location.origin).searchParams;

function setup() {
  const events = { close: jest.fn() } as unknown as EventSource;
  const search = createSearchSession('A', events);
  const progress = jest.fn();
  const leave = search.subscribe(progress);
  const send = (data: unknown) =>
    events.onmessage?.(
      new MessageEvent('message', { data: JSON.stringify(data) })
    );
  send({ type: 'start', totalSources: 3 });
  send({ type: 'source_result', results: [movie] });
  preparePlayback(search, url);
  leave();
  return { events, progress, send };
}

describe('search to playback', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('plays from the first batch and appends only new matching sources', () => {
    const { events, send, progress } = setup();
    expect(progress).toHaveBeenLastCalledWith(
      expect.objectContaining({ completed: 1, total: 3 })
    );
    const update = jest.fn();
    const playback = takePlayback(params(), update);
    expect(playback?.sources).toEqual([movie]);
    expect(events.close).not.toHaveBeenCalled();
    send({
      type: 'source_result',
      results: [
        { ...movie, episodes: ['replacement'] },
        other,
        { ...other, id: '2', year: '2024' },
        { ...other, id: '3', episodes: ['1', '2'] },
        { ...other, id: '4', title: 'ABC' },
        { ...other, id: '5', episodes: [] },
      ],
    });
    expect(update).toHaveBeenLastCalledWith([movie, other]);
    send({ type: 'source_error' });
    send({ type: 'complete' });
    expect(events.close).toHaveBeenCalledTimes(1);
    expect(takePlayback(params(), update)).toBeNull();
  });

  it('keeps results received while neither page is mounted', () => {
    const { send } = setup();
    send({ type: 'source_result', results: [other] });
    send({ type: 'complete' });
    expect(takePlayback(params(), jest.fn())?.sources).toEqual([movie, other]);
  });

  it('reuses a completed non-streaming search only for the selected source', () => {
    const route = url.replace('prefer=true', 'source=b&id=1');
    const search = createSearchSession('A', [movie, other]);
    preparePlayback(search, route);
    expect(takePlayback(params(route), jest.fn())?.sources).toEqual([
      movie,
      other,
    ]);
    preparePlayback(createSearchSession('A', [movie]), route);
    expect(takePlayback(params(route), jest.fn())).toBeNull();
  });

  it('falls back on a different route or query', () => {
    const { events } = setup();
    expect(takePlayback(params(url + '&source=b&id=1'), jest.fn())).toBeNull();
    expect(events.close).toHaveBeenCalled();
    preparePlayback(createSearchSession('B', [movie]), url);
    expect(takePlayback(params(), jest.fn())).toBeNull();
  });

  it('expires abandoned navigations and releases the connection', () => {
    const { events } = setup();
    jest.advanceTimersByTime(11000);
    expect(events.close).toHaveBeenCalledTimes(1);
    expect(takePlayback(params(), jest.fn())).toBeNull();
  });

  it('stops listening when leaving playback', () => {
    const { events, send } = setup();
    const update = jest.fn();
    const playback = takePlayback(params(), update);
    playback?.unsubscribe();
    expect(events.close).toHaveBeenCalledTimes(1);
    send({ type: 'source_result', results: [other] });
    expect(update).not.toHaveBeenCalled();
  });

  it('keeps usable sources if the stream fails', () => {
    const { events } = setup();
    events.onerror?.(new Event('error'));
    expect(events.close).toHaveBeenCalledTimes(1);
    expect(takePlayback(params(), jest.fn())?.sources).toEqual([movie]);
  });

  it('closes a stalled stream even while playback remains mounted', () => {
    const { events } = setup();
    takePlayback(params(), jest.fn());
    jest.advanceTimersByTime(31000);
    expect(events.close).toHaveBeenCalledTimes(1);
  });

  it.each(['{', '{"type":"source_result","results":null}'])(
    'handles invalid stream data %s',
    (data) => {
      const { events } = setup();
      events.onmessage?.(new MessageEvent('message', { data }));
      expect(events.close).toHaveBeenCalledTimes(1);
      expect(takePlayback(params(), jest.fn())?.sources).toEqual([movie]);
    }
  );
});
