import { isPrinterSlug } from '@/services/printer-pages/slug'

const endpoint = /^[a-f0-9]{64}$/
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

export interface LibraryReference {
  item: string;
  version?: number;
}

export function readWatchLibrary (query: Record<string, unknown>): LibraryReference | null {
  const item = query.library
  const version = query.version
  if (typeof item !== 'string' || !uuid.test(item)) return null
  if (version === undefined) return { item: item.toLowerCase() }
  if (typeof version !== 'string' || !/^[1-9][0-9]*$/.test(version)) return null
  const number = Number(version)
  return Number.isSafeInteger(number) ? { item: item.toLowerCase(), version: number } : null
}

export function readWatchPrinter (value: unknown): string | null {
  return typeof value === 'string' && endpoint.test(value) ? value : null
}

export type WatchTarget =
  | { kind: 'cloud', slug: string, printerId: string }
  | { kind: 'local', slug: string, instance: { endpointId?: string | null } }
  | { kind: 'foreign', slug: string }

export function watchControlPath (slug: string, library?: LibraryReference | null): string | null {
  if (!isPrinterSlug(slug)) return null
  const params = new URLSearchParams({ watch: '1' })
  if (library) {
    const checked = readWatchLibrary({ library: library.item, version: library.version?.toString() })
    if (checked) {
      params.set('library', checked.item)
      if (checked.version !== undefined) params.set('version', String(checked.version))
    }
  }
  return `/${slug}/control?${params}`
}

export function findWatchTarget (id: string, targets: readonly WatchTarget[]): WatchTarget | undefined {
  return targets.find(target => target.kind === 'cloud' && target.printerId === id) ??
    targets.find(target => target.kind === 'local' && target.instance.endpointId === id)
}

export function watchEntryPath (id: string, library?: LibraryReference): string | null {
  if (!readWatchPrinter(id)) return null
  const params = new URLSearchParams({ printer: id })
  if (library) {
    params.set('library', library.item)
    if (library.version !== undefined) params.set('version', String(library.version))
  }
  return `/print/watch?${params}`
}
