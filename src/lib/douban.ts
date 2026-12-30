import { isImageContentType } from './proxy-guard';

const winners = new Map<string, { index: number; until: number }>();

// 只在首选线路慢或失败时追加请求，已在途的慢请求仍有机会胜出。
function selectRoute<T>(
  url: string,
  preference: string | null,
  poster: boolean,
  request: (target: string, signal: AbortSignal) => Promise<T>
): Promise<T> {
  const source = new URL(url);
  const candidates = [url];
  if (preference) {
    for (const suffix of ['net', 'com']) {
      const backup = new URL(source);
      backup.hostname = poster
        ? 'img.doubanio.cmliussss.' + suffix
        : source.hostname.replace(/douban\.com$/, 'douban.cmliussss.' + suffix);
      candidates.push(backup.href);
    }
  }

  const preferred =
    preference === 'cmliussss-cdn-tencent'
      ? 1
      : preference === 'cmliussss-cdn-ali'
      ? 2
      : 0;
  const key = source.hostname + ':' + preferred;
  const last = preference && winners.get(key);
  const first = last && last.until > Date.now() ? last.index : preferred;
  const order = [
    first,
    ...candidates.map((_, i) => i).filter((i) => i !== first),
  ];
  const delay = poster ? 1800 : 900;

  return new Promise<T>((resolve, reject) => {
    const active = new Set<AbortController>();
    let timer: ReturnType<typeof setTimeout>;
    let done = false;
    const deadline = setTimeout(
      () => {
        finish();
        reject(new Error('豆瓣请求超时'));
      },
      preference ? delay * 3 + 2000 : 10000
    );

    function finish() {
      done = true;
      clearTimeout(timer);
      clearTimeout(deadline);
      active.forEach((controller) => controller.abort());
    }

    async function start() {
      clearTimeout(timer);
      const index = order.shift();
      if (index === undefined || done) return;
      const controller = new AbortController();
      active.add(controller);
      if (order.length) timer = setTimeout(start, delay);
      try {
        const result = await request(candidates[index], controller.signal);
        if (done) return;
        active.delete(controller);
        finish();
        // 不续期，避免高频访问让备用线路一直占用首选位置。
        if (preference && index === preferred) winners.delete(key);
        else if (preference && index !== first) {
          winners.set(key, { index, until: Date.now() + 120000 });
        }
        resolve(result);
      } catch (error) {
        if (done) return;
        active.delete(controller);
        controller.abort();
        if (order.length) void start();
        else if (!active.size) {
          finish();
          reject(error);
        }
      }
    }
    void start();
  });
}

export function fetchDoubanData<T>(
  url: string,
  preference: string | null = null
): Promise<T> {
  const field =
    new URL(url).hostname === 'movie.douban.com' ? 'subjects' : 'items';
  return selectRoute(url, preference, false, async (target, signal) => {
    const response = await fetch(target, {
      signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
        Referer: 'https://movie.douban.com/',
        Accept: 'application/json, text/plain, */*',
        Origin: 'https://movie.douban.com',
      },
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    if (!Array.isArray(data?.[field])) throw new Error('豆瓣列表格式错误');
    return data;
  });
}

export function fetchDoubanPoster(
  url: string,
  headers: HeadersInit,
  preference: string
) {
  return selectRoute(url, preference, true, async (target, signal) => {
    const response = await fetch(target, { headers, signal });
    if (
      !response.ok ||
      !isImageContentType(response.headers.get('content-type')) ||
      !response.body
    ) {
      throw new Error('无效的豆瓣海报');
    }
    return response;
  });
}
