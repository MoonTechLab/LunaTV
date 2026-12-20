import type { SearchResult } from '@/lib/types';

interface Snapshot {
  results: SearchResult[];
  total: number;
  completed: number;
  done: boolean;
}

type Listener = (snapshot: Snapshot) => void;
export type SearchSession = ReturnType<typeof createSearchSession>;

// 搜索页和播放页共享一次请求。订阅时立即重放快照，避免丢失路由切换期间的结果。
export function createSearchSession(
  query: string,
  input: EventSource | SearchResult[]
) {
  const listeners = new Set<Listener>();
  let snapshot: Snapshot = Array.isArray(input)
    ? { results: input, total: 1, completed: 1, done: true }
    : { results: [], total: 0, completed: 0, done: false };

  function publish(change: Partial<Snapshot>) {
    snapshot = { ...snapshot, ...change };
    listeners.forEach((listener) => listener(snapshot));
  }

  const stream = Array.isArray(input) ? null : input;
  let timeout: ReturnType<typeof setTimeout>;
  function finish() {
    if (snapshot.done) return;
    clearTimeout(timeout);
    stream?.close();
    publish({ done: true });
    listeners.clear();
  }

  if (stream) {
    timeout = setTimeout(finish, 30000);
    stream.onerror = finish;
    stream.onmessage = ({ data }) => {
      if (snapshot.done) return;
      let message;
      try {
        message = JSON.parse(data);
      } catch {
        return finish();
      }
      switch (message?.type) {
        case 'start':
          publish({ total: Number(message.totalSources) || 0 });
          break;
        case 'source_result':
          if (!Array.isArray(message.results)) return finish();
          publish({
            completed: snapshot.completed + 1,
            results: snapshot.results.concat(message.results),
          });
          break;
        case 'source_error':
          publish({ completed: snapshot.completed + 1 });
          break;
        case 'complete':
          finish();
      }
    };
  }

  function subscribe(listener: Listener) {
    if (!snapshot.done) listeners.add(listener);
    listener(snapshot);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) finish();
    };
  }

  return { query, subscribe };
}

interface PendingPlayback {
  route: string;
  session: SearchSession;
  release: () => void;
}

let pending: PendingPlayback | undefined;

function clearPending() {
  pending?.release();
  pending = undefined;
}

// 只在当前标签页保留一次导航，不把播放地址写入 URL 或持久化存储。
export function preparePlayback(session: SearchSession, url: string) {
  clearPending();
  const params = new URL(url, location.origin).searchParams;
  if ((params.get('stitle') || params.get('title'))?.trim() !== session.query)
    return;
  const release = session.subscribe(() => undefined);
  const timer = setTimeout(clearPending, 10000);
  pending = {
    session,
    route: params.toString(),
    release() {
      clearTimeout(timer);
      release();
    },
  };
}

export function takePlayback(
  params: Pick<URLSearchParams, 'get' | 'toString'>,
  onMore: (results: SearchResult[]) => void
) {
  if (!pending || pending.route !== params.toString()) {
    clearPending();
    return null;
  }

  const title = params.get('title')?.replaceAll(' ', '').toLowerCase();
  const year = params.get('year');
  const type = params.get('stype');
  const source = params.get('source');
  const id = params.get('id');
  const seen = new Set<string>();
  let offset = 0;
  let sources: SearchResult[] = [];
  const unsubscribe = pending.session.subscribe(({ results }) => {
    const fresh = results.slice(offset).filter((item) => {
      if (
        !item?.source ||
        !item.id ||
        typeof item.title !== 'string' ||
        !Array.isArray(item.episodes) ||
        !item.episodes[0] ||
        item.title.replaceAll(' ', '').toLowerCase() !== title ||
        (year && (item.year || 'unknown') !== year) ||
        (item.episodes.length === 1 ? 'movie' : 'tv') !== type
      )
        return false;
      const key = JSON.stringify([item.source, item.id]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    offset = results.length;
    if (!fresh.length) return;
    const initial = !sources.length;
    sources = sources.concat(fresh);
    if (!initial) onMore(sources.slice());
  });
  clearPending();
  if (
    !sources.length ||
    ((source || id) &&
      !sources.some((item) => item.source === source && item.id === id))
  ) {
    unsubscribe();
    return null;
  }
  return { sources: sources.slice(), unsubscribe };
}
