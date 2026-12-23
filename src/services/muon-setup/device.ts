/**
 * Who sets a printer up, in words (`app_setup`): what this browser says it is,
 * and what to call the one the printer says is holding.
 */
import type { DeviceKind, SetupDriver } from './types'

/** This browser, as the printer's screen should name it. An iPad says it is a Mac, but has fingers. */
export const thisDevice = (userAgent: string = navigator.userAgent, touchPoints: number = navigator.maxTouchPoints ?? 0): DeviceKind => {
  if (/iPhone|iPod/.test(userAgent)) return 'iphone'
  if (/iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return 'ipad'
  if (/Android/.test(userAgent)) return 'android'
  if (/Macintosh|Mac OS X/.test(userAgent)) return 'mac'
  if (/Windows/.test(userAgent)) return 'windows'
  if (/Linux|CrOS/.test(userAgent)) return 'linux'
  return 'browser'
}

const NOUNS: Record<DeviceKind, [string, string]> = {
  iphone: ['An', 'iPhone'],
  ipad: ['An', 'iPad'],
  android: ['An', 'Android phone'],
  mac: ['A', 'Mac'],
  windows: ['A', 'Windows computer'],
  linux: ['A', 'Linux computer'],
  browser: ['A', 'web browser']
}

/**
 * "Jack's iPhone", "An iPhone". A device that says nothing is an older app's phone ("A phone"); one the printer
 * can't place (`other`) is "A device".
 */
export const holderName = (driver: Pick<SetupDriver, 'device' | 'person'> | null | undefined): string => {
  const known = NOUNS[driver?.device as DeviceKind]
  if (driver?.person) return `${driver.person}'s ${known ? known[1] : 'device'}`
  if (known) return `${known[0]} ${known[1]}`
  return driver?.device ? 'A device' : 'A phone'
}
