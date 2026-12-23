// The app is in neither store yet, so all three point at the landing page until the store links exist.
export const APP_LANDING_URL = 'https://muon3d.com/app'
export const APP_STORE_URL = 'https://muon3d.com/app'
export const PLAY_STORE_URL = 'https://muon3d.com/app'

/**
 * The app's store addresses, for the page behind the printer's QR code (/new).
 * THE ONE SETTING that switches it over: empty while the app is in no store
 * (the page then says the app is coming and offers no button); with both
 * filled in, the page offers the download.
 */
export const APP_STORES: { ios: string, android: string } = {
  ios: '',
  android: ''
}
