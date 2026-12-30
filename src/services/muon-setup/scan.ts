import type { Location } from 'vue-router'

// Fill in both listings when available.
export const appStores = { ios: '', android: '' }

export function scanCode ({ p, id }: NonNullable<Location['query']>) {
  if ((p !== undefined && (typeof p !== 'string' || !/^(?:[0-9a-f]{16}|[0-9a-f]{64})$/i.test(p))) ||
      (id !== undefined && (typeof id !== 'string' || !/^[0-9a-f]{4}$/i.test(id)))) {
    return { p: '', id: '' }
  }
  return { p: p?.toLowerCase() ?? '', id: id?.toLowerCase() ?? '' }
}

export function addPrinterLink ({ p, id }: ReturnType<typeof scanCode>) {
  const query = new URLSearchParams({ add: '1' })
  if (p) query.set('p', p)
  if (id) query.set('id', id)
  return 'muon3d:///?' + query.toString()
}

/** A display name may already include the four characters. Never add a different ending. */
export function setupName (name: string, suffix: string) {
  const match = /^(?:muon-)?([a-z]{3,22})(?:(?:-|\s*·\s*)([0-9a-f]{4}))?$/i.exec(name)
  if (!match || (match[2] && match[2].toLowerCase() !== suffix)) return ''
  return match[1][0].toUpperCase() + match[1].slice(1).toLowerCase()
}
