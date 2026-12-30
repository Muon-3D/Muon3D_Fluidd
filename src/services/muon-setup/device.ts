/** What this device is, in the words the printer's screen knows ("A Windows computer is setting up Mallow"). */
export type SetupDevice = 'iphone' | 'ipad' | 'android' | 'mac' | 'windows' | 'linux' | 'browser'

export function thisDevice (nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator): SetupDevice {
  const ua = nav.userAgent
  if (/iPhone|iPod/.test(ua)) return 'iphone'
  // An iPad says it is a Mac; no Mac has a touch screen.
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1)) return 'ipad'
  if (/Android/.test(ua)) return 'android'
  if (/Macintosh|Mac OS X/.test(ua)) return 'mac'
  if (/Windows/.test(ua)) return 'windows'
  if (/Linux|CrOS/.test(ua)) return 'linux'
  return 'browser'
}
