/* eslint-env jest */
import { fetchDoubanData, fetchDoubanPoster } from './douban';
import { getDoubanCategories } from './douban.client';

const url = 'https://m.douban.com/rexxar/api/v2/subject/recent_hot/tv?start=0';
const image = 'https://img3.doubanio.com/view/photo/poster.jpg';
const json = (data) => ({ ok: true, json: async () => data });
const original = global.fetch;

beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());
beforeEach(() => {
  global.fetch = jest.fn();
  localStorage.clear();
  window.RUNTIME_CONFIG = { DOUBAN_PROXY_TYPE: 'direct' };
});
afterEach(() => {
  jest.advanceTimersByTime(300000);
  global.fetch = original;
});

test('健康线路只发一次，空列表也算成功', async () => {
  fetch.mockResolvedValue(json({ items: [] }));
  await expect(fetchDoubanData(url, 'direct')).resolves.toEqual({ items: [] });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('错误数据和非 200 响应自动换线，短期记住成功线路后再探测原线路', async () => {
  fetch
    .mockResolvedValueOnce(json({ error: 'blocked' }))
    .mockResolvedValueOnce({ ok: false, status: 522 })
    .mockResolvedValue(json({ items: [] }));
  await fetchDoubanData(url, 'direct');
  expect(fetch).toHaveBeenCalledTimes(3);
  const winner = fetch.mock.calls[2][0];
  await fetchDoubanData(url, 'direct');
  expect(fetch.mock.calls[3][0]).toBe(winner);
  jest.advanceTimersByTime(180000);
  await fetchDoubanData(url, 'direct');
  expect(fetch.mock.calls[4][0]).toBe(url);
});

test('慢线路不阻塞备用，获胜后取消慢请求', async () => {
  fetch
    .mockImplementationOnce(() => new Promise(() => undefined))
    .mockResolvedValue(json({ items: [] }));
  const pending = fetchDoubanData(url, 'direct');
  jest.advanceTimersByTime(1100);
  expect(fetch).toHaveBeenCalledTimes(2);
  await pending;
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
});

test('全部失败会结束，手动直连不换线', async () => {
  fetch.mockResolvedValue({ ok: false, status: 502 });
  await expect(fetchDoubanData(url, 'direct')).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(3);
  fetch.mockClear();
  await expect(fetchDoubanData(url)).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('海报跳过非图片，保持路径，独立于列表的线路', async () => {
  const pic = { ok: true, body: {}, headers: { get: () => 'image/jpeg' } };
  fetch
    .mockResolvedValueOnce({ ok: true, headers: { get: () => 'text/html' } })
    .mockResolvedValueOnce(pic)
    .mockResolvedValue(json({ items: [] }));
  await expect(fetchDoubanPoster(image, {}, 'server')).resolves.toBe(pic);
  expect(fetch.mock.calls[1][0]).toBe(
    'https://img.doubanio.cmliussss.net/view/photo/poster.jpg'
  );
  await fetchDoubanData(url, 'direct');
  expect(fetch.mock.calls[2][0]).toBe(url);
});

test('旧 CDN 设置不会锁死自动模式，手动选择可固定', async () => {
  const params = { kind: 'tv', category: 'tv', type: 'tv' };
  localStorage.setItem('doubanDataSource', 'cmliussss-cdn-tencent');
  fetch.mockResolvedValue(json({ code: 200, list: [], items: [] }));
  await getDoubanCategories(params);
  expect(fetch.mock.calls[0][0]).toContain('&auto=direct');
  localStorage.setItem('doubanDataRoute', 'direct');
  await getDoubanCategories(params);
  expect(fetch.mock.calls[1][0]).not.toContain('auto=');
  localStorage.setItem('doubanDataRoute', 'cmliussss-cdn-ali');
  await getDoubanCategories(params);
  expect(fetch.mock.calls[2][0]).toContain('https://m.douban.cmliussss.com/');
});

test('挂起的所有请求均在总时限内取消', async () => {
  fetch.mockImplementation(() => new Promise(() => undefined));
  const pending = fetchDoubanData(url, 'direct');
  jest.advanceTimersByTime(5000);
  await expect(pending).rejects.toThrow('超时');
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch.mock.calls.every(([, init]) => init.signal.aborted)).toBe(true);
});

test('用户手动固定后再切回自动，不再固定旧线路', async () => {
  const params = { kind: 'tv', category: 'tv', type: 'tv' };
  localStorage.setItem('doubanDataRoute', 'cmliussss-cdn-tencent');
  fetch.mockResolvedValue(json({ items: [], list: [], code: 200 }));
  await getDoubanCategories(params);
  localStorage.setItem('doubanDataRoute', 'auto');
  await getDoubanCategories(params);
  expect(fetch.mock.calls[0][0]).toContain('m.douban.cmliussss.net');
  expect(fetch.mock.calls[1][0]).toContain('&auto=direct');
});
