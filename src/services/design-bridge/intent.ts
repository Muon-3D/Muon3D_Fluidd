/** /design?library=<id>&version=<n>, or null when it is not one. Only an id and a version: never a URL or a token. */
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function readDesignOpen (query: Record<string, unknown>): { item: string, version: number | null } | null {
  const { library, version } = query
  if (typeof library !== 'string' || !uuid.test(library) || query.publication !== undefined) return null
  if (version === undefined) return { item: library, version: null }
  if (typeof version !== 'string' || !/^[1-9][0-9]{0,6}$/.test(version) || Number(version) > 1_000_000) return null
  return { item: library, version: Number(version) }
}
