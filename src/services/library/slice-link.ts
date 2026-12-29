export type LibraryLink =
  | { kind: 'own', id: string, version: number | null }
  | { kind: 'public', id: string, version: number | null, file: string | null }

/** The address's parameters that name a Library model. */
export const LIBRARY_LINK_PARAMS = ['library', 'publication', 'version', 'file'] as const

type Query = Record<string, unknown>

const ID = /^[\w-]{1,128}$/
export const validId = (value: unknown): value is string => typeof value === 'string' && ID.test(value)
const unsafe = /^(?:url|token|access_token|key|assertion|authorization|signature|auth)$/i

/** What the address asks for: a model, nothing (null), or `bad` when it means to name one and can't be read. */
export function readLibraryLink (query: Query): LibraryLink | 'bad' | null {
  const { library, publication, version, file } = query
  if (library === undefined && publication === undefined) return null
  if (Object.keys(query).some(key => unsafe.test(key))) return 'bad'
  if (library !== undefined && publication !== undefined) return 'bad'
  const id = library ?? publication
  if (!validId(id) || (file !== undefined && !validId(file))) return 'bad'
  // An empty version is an older link's way to say "the newest".
  const number = version === undefined || version === '' ? null : Number(version)
  if (number !== null && (typeof version !== 'string' || !/^[1-9]\d*$/.test(version) || !Number.isSafeInteger(number))) return 'bad'
  if (library !== undefined) return { kind: 'own', id, version: number }
  return { kind: 'public', id, version: number, file: file ?? null }
}

/** The query that names a model, for a link to Slice: never a public id as if it were the person's own. */
export function libraryLinkQuery (link: { kind: 'own' | 'public', id: string, version?: number | null, file?: string | null }): Record<string, string> {
  return {
    [link.kind === 'own' ? 'library' : 'publication']: link.id,
    ...(link.version ? { version: String(link.version) } : {}),
    ...(link.kind === 'public' && link.file ? { file: link.file } : {})
  }
}

/** The address's query without the model it named. */
export function withoutLibraryLink (query: Query): Query {
  const rest = { ...query }
  for (const name of LIBRARY_LINK_PARAMS) delete rest[name]
  for (const name of Object.keys(rest)) if (unsafe.test(name)) delete rest[name]
  return rest
}
