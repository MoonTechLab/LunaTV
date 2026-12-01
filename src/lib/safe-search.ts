import { normalizeTitle, searchTmdbTitles } from '@/lib/tmdb-search';

// Keep the lookup local to this search, including all its streaming batches.
export function createSafeSearchFilter(query: string) {
  const token = process.env.TMDB_API_READ_TOKEN?.trim();
  let lookup: Promise<Set<string>> | undefined;

  return async <T extends { title: string }>(results: T[]): Promise<T[]> => {
    if (!token || !results.length) return results;
    lookup ??= searchTmdbTitles(query, token);
    const titles = await lookup;
    return results.filter((item) => titles.has(normalizeTitle(item.title)));
  };
}
