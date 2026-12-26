import type { LegalDoc } from './types'

export type LegalDocId = 'privacy' | 'terms' | 'cookies' | 'printer-data' | 'library' | 'beta-terms'

/** The order of the left nav. */
export const LEGAL_DOC_IDS: LegalDocId[] = ['privacy', 'terms', 'cookies', 'printer-data', 'library', 'beta-terms']

export function isLegalDocId (id: unknown): id is LegalDocId {
  return typeof id === 'string' && (LEGAL_DOC_IDS as string[]).includes(id)
}

/** One document's text, loaded with the page's chunk. */
export async function loadLegalDoc (id: LegalDocId): Promise<LegalDoc> {
  switch (id) {
    case 'privacy': return (await import('./privacy')).default
    case 'terms': return (await import('./terms')).default
    case 'cookies': return (await import('./cookies')).default
    case 'printer-data': return (await import('./printer-data')).default
    case 'library': return (await import('./library')).default
    default: return (await import('./beta-terms')).default
  }
}

/** The nav needs every title, not every body. */
export const LEGAL_NAV: Record<LegalDocId, string> = {
  privacy: 'Privacy notice',
  terms: 'Terms of service',
  cookies: 'Cookies',
  'printer-data': 'Printer data',
  library: 'Library',
  'beta-terms': 'Beta terms'
}
