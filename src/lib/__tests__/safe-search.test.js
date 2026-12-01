/** @jest-environment node */
/* eslint-env jest */
import '../../../tests/web-globals';

import { searchFromApi } from '@/lib/downstream';
import { createSafeSearchFilter } from '@/lib/safe-search';

import { GET as searchOne } from '@/app/api/search/one/route';
import { GET as search } from '@/app/api/search/route';
import { GET as suggest } from '@/app/api/search/suggestions/route';
import { GET as stream } from '@/app/api/search/ws/route';

jest.mock('@/lib/auth', () => ({
  getAuthInfoFromCookie: () => ({ username: 'viewer' }),
}));
jest.mock('@/lib/config', () => ({
  getAvailableApiSites: () => [{ key: 'a' }, { key: 'b' }],
  getCacheTime: () => 60,
  getConfig: () => ({ SiteConfig: { DisableYellowFilter: false } }),
}));
jest.mock('@/lib/downstream', () => ({ searchFromApi: jest.fn() }));

const savedToken = process.env.TMDB_API_READ_TOKEN;
const savedFetch = global.fetch;
const film = { title: '月光' };
const series = { title: '月光城' };
const unlisted = { title: '月光番外' };
const candidates = [film, series, unlisted, { ...film, type_name: '伦理片' }];
const catalog = [
  {
    media_type: 'movie',
    adult: false,
    title: 'Moonlight',
    original_title: film.title,
  },
  { media_type: 'tv', adult: false, name: series.title },
  { media_type: 'movie', adult: true, title: unlisted.title },
  { media_type: 'tv', name: unlisted.title },
  { media_type: 'person', adult: false, name: unlisted.title },
];

beforeEach(() => {
  jest.spyOn(global, 'setTimeout');
  process.env.TMDB_API_READ_TOKEN = 'test-token';
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ results: catalog }),
  });
  searchFromApi.mockResolvedValue(candidates);
});

afterEach(() => {
  if (savedToken === undefined) delete process.env.TMDB_API_READ_TOKEN;
  else process.env.TMDB_API_READ_TOKEN = savedToken;
  for (const timer of setTimeout.mock?.results || []) clearTimeout(timer.value);
  global.fetch = savedFetch;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('unconfigured searches preserve the source results without calling TMDB', async () => {
  delete process.env.TMDB_API_READ_TOKEN;
  expect(await createSafeSearchFilter('月光')(candidates)).toBe(candidates);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('concurrent sources share one lookup and retain exact catalog titles and aliases', async () => {
  const filter = createSafeSearchFilter('月光');
  const alias = { title: '  MOONLIGHT  ' };
  expect(
    await Promise.all([filter([alias, unlisted]), filter([series])])
  ).toEqual([[alias], [series]]);
  expect(global.fetch).toHaveBeenCalledTimes(1);
  const [url, options] = global.fetch.mock.calls[0];
  expect(new URL(url).searchParams.get('query')).toBe('月光');
  expect(new URL(url).searchParams.get('include_adult')).toBe('false');
  expect(options.headers.Authorization).toBe('Bearer test-token');
});

test('an unavailable catalog yields no confirmed titles', async () => {
  global.fetch.mockResolvedValueOnce({ ok: false, status: 429 });
  expect(await createSafeSearchFilter('月光')([film])).toEqual([]);
});

test('timeout aborts the catalog request and hides unconfirmed results', async () => {
  jest.useFakeTimers();
  global.fetch.mockImplementationOnce(
    (_url, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      })
  );
  const result = createSafeSearchFilter('月光')([film]);
  jest.runAllTimers();
  expect(await result).toEqual([]);
});

const request = { url: 'http://localhost/api/search?q=月光&resourceId=a' };

test('normal search keeps verified results from both sources after category filtering', async () => {
  expect((await (await search(request)).json()).results).toEqual([
    film,
    series,
    film,
    series,
  ]);
});

test('single-source search retains its exact match and reports unverified titles as missing', async () => {
  expect((await (await searchOne(request)).json()).results).toEqual([film]);
  expect(
    (await searchOne({ url: request.url.replace('月光', unlisted.title) }))
      .status
  ).toBe(404);
});

test('suggestions are derived only from verified titles', async () => {
  const { suggestions } = await (await suggest(request)).json();
  expect(suggestions.map((item) => item.text)).toEqual([
    film.title,
    series.title,
  ]);
});

test('streaming emits only verified titles and counts the emitted results', async () => {
  const body = await (await stream(request)).text();
  const events = body
    .trim()
    .split('\n\n')
    .map((event) => JSON.parse(event.slice('data: '.length)));
  expect(
    events
      .filter((event) => event.type === 'source_result')
      .map((event) => event.results)
  ).toEqual([
    [film, series],
    [film, series],
  ]);
  expect(events[events.length - 1]).toMatchObject({
    type: 'complete',
    totalResults: 4,
  });
  expect(global.fetch).toHaveBeenCalledTimes(1);
});
