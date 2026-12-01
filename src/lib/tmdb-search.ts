export function normalizeTitle(value: unknown) {
  return typeof value === 'string'
    ? value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
    : '';
}

export async function searchTmdbTitles(query: string, token: string) {
  const titles = new Set<string>();
  const params = new URLSearchParams({
    query,
    include_adult: 'false',
    language: 'zh-CN',
  });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(
      `https://api.themoviedb.org/3/search/multi?${params}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
        cache: 'no-store',
      }
    );
    if (!response.ok) return titles;

    const payload = await response.json();
    if (!Array.isArray(payload?.results)) return titles;
    for (const item of payload.results) {
      if (item?.adult !== false) continue;
      let names: unknown[];
      if (item.media_type === 'movie')
        names = [item.title, item.original_title];
      else if (item.media_type === 'tv')
        names = [item.name, item.original_name];
      else continue;
      for (const name of names) {
        const title = normalizeTitle(name);
        if (title) titles.add(title);
      }
    }
  } catch {
    // An unavailable catalog cannot confirm a title.
  } finally {
    clearTimeout(timeout);
  }
  return titles;
}
