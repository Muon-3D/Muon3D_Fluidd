import list from './muon-products.json'

export const CONTROL_ROUTES = { control: '/' } as const

/** The Library, for the links to it elsewhere in Control: the list's address, without its last slash. */
export const LIBRARY_URL = list.library.address.replace(/\/$/, '')

export const DISCOVER_URL = list.products.find(p => p.id === 'discover')!.address

export const ANDROID_STORE_URL = 'https://play.google.com/store/apps/details?id=com.muon3d.app'

export function appLinkFor (ua: string, page: string): string {
  return /android/i.test(ua) ? ANDROID_STORE_URL : page
}
