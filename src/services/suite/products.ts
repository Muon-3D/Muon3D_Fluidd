export type SuiteProductId = 'control' | 'slicer' | 'library' | 'app'

export interface SuiteProduct {
  id: SuiteProductId
  name: string
  description: string
  icon: string
  kind: 'current' | 'route' | 'external' | 'app'
  href: string
}

/** The hosted slicer. The suite menu opens VUE_MUON_SLICER_URL's origin instead when a build sets one (slicerLinkBase). */
export const SLICER_URL = 'https://slicer.muon3d.com/'
export const LIBRARY_URL = 'https://library.muon3d.com'
export const MUON_APP_URL = 'https://muon3d.com/app'
export const ANDROID_STORE_URL = 'https://play.google.com/store/apps/details?id=com.muon3d.app'

export const SUITE_PRODUCTS: readonly SuiteProduct[] = [
  { id: 'control', name: 'Control', description: 'Your printers, files and sharing', icon: 'printer', kind: 'current', href: '/' },
  { id: 'slicer', name: 'Slicer', description: 'Prepare a model for the M1', icon: 'slicer', kind: 'external', href: SLICER_URL },
  { id: 'library', name: 'Library', description: 'Models to browse, save and print', icon: 'library', kind: 'external', href: LIBRARY_URL },
  { id: 'app', name: 'Muon app', description: 'Your printers on iPhone and Android', icon: 'phone', kind: 'app', href: MUON_APP_URL }
]

export function appLinkFor (ua: string): string {
  return /android/i.test(ua) ? ANDROID_STORE_URL : MUON_APP_URL
}
