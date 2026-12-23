/**
 * A printer's address in Fluidd: /boxwood-367a, /boxwood-367a/jobs (U1).
 *
 * The slug is the printer's name and a four-character suffix, so it is
 * readable, survives a move to a new IP address, and can never be mistaken
 * for one of Fluidd's own routes (/jobs, /link) or for a path the printer's
 * nginx sends to Moonraker (/printer…, /server…: see `RESERVED_PREFIX`).
 *
 * - A Muon3D printer: its name and serial suffix, from `/server/muon/identity`
 *   or the `.local` name built from them (`muon-boxwood-367a.local`).
 * - An account printer: its name when that has a slug's shape, else its name
 *   and four characters of a hash of its stable EndpointId (KAN-1279: the
 *   complete id is not a valid route).
 * - Any other Klipper printer: its name and four characters of a hash of its
 *   address.
 */

/** The shape of every slug: words, then a hyphen and four letters or digits. */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*-[a-z0-9]{4}$/

/**
 * The same shape for a route parameter. vue-router's path-to-regexp 1.x
 * takes no groups inside a parameter's pattern, so this one is a little
 * looser; `isPrinterSlug` is the exact test.
 */
export const ROUTE_SLUG_PATTERN = '[a-z0-9][a-z0-9-]*-[a-z0-9]{4}'

/**
 * Paths the printer's nginx proxies to Moonraker without a trailing slash
 * (`^/(printer|api|access|server|machine|websocket)`), so a page there would
 * never reach Fluidd. A slug that starts with one is prefixed with `p-`.
 */
const RESERVED_PREFIX = /^(?:printer|api|access|server|machine|websocket)/

const MAX_WORDS_LENGTH = 40

/** Lower-case words joined by hyphens: "Boxwood · 367A" is `boxwood-367a`. */
export function slugify (text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function finish (words: string, suffix: string): string {
  let head = slugify(words).slice(0, MAX_WORDS_LENGTH).replace(/-+$/, '') || 'm1'
  if (RESERVED_PREFIX.test(head)) head = `p-${head}`
  return `${head}-${suffix}`
}

/**
 * A printer's machine name, `muon-hazel-41c2` (the `.local` name without `.local`), without its `muon-`: the address of
 * `muon-hazel-41c2.local` is /hazel-41c2, so the name it gives itself must say the same (KAN-11653). Only that exact shape
 * is cut: no spaces, and the serial suffix at the end. A person's own name that begins with "muon" ("Muonster",
 * "Muon Blue", "muon-blue") is left whole.
 */
function withoutMachinePrefix (name: string): string {
  const text = name.trim()
  return /^muon-[a-z0-9]+(?:-[a-z0-9]+)*-[a-z0-9]{4}$/i.test(text) ? text.slice('muon-'.length) : name
}

/** Four letters or digits from any text, stable for the same text. */
export function hash4 (text: string): string {
  // FNV-1a, 32 bit: tiny, and stable across browsers.
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36).padStart(4, '0').slice(-4)
}

/** Whether `text` has the shape of a printer slug. */
export function isPrinterSlug (text: string): boolean {
  return SLUG.test(text)
}

/** The last four characters of a slug: the part a rename never changes. */
export function slugSuffix (slug: string): string {
  return slug.slice(-4)
}

interface Identity {
  name?: unknown
  derived_name?: unknown
  suffix?: unknown
}

/** A Muon3D printer's slug from `/server/muon/identity`, or null. */
export function slugForIdentity (identity: Identity | null | undefined): string | null {
  const suffix = typeof identity?.suffix === 'string' ? identity.suffix.trim().toLowerCase() : ''
  if (!/^[a-z0-9]{4}$/.test(suffix)) return null
  const name = typeof identity?.name === 'string' && identity.name.trim()
    ? identity.name
    : typeof identity?.derived_name === 'string' ? identity.derived_name : ''
  // A name that already ends in the suffix ("Boxwood 367A") isn't doubled.
  const words = slugify(withoutMachinePrefix(name)).replace(new RegExp(`-?${suffix}$`), '')
  return finish(words, suffix)
}

/** A slug from a printer's `.local` name, `muon-boxwood-367a.local`, or null. */
export function slugForMdnsHost (host: string | null | undefined): string | null {
  const match = /^muon-([a-z0-9-]+)-([a-z0-9]{4})\.local$/i.exec(host ?? '')
  return match ? finish(match[1], match[2].toLowerCase()) : null
}

/**
 * An account printer's route key. It is the printer's name when that already
 * has a slug's shape ("Boxwood · 367A" is `boxwood-367a`); else its words and
 * four characters of its stable EndpointId, so two printers called "Walnut"
 * stay apart. The complete id never goes in a route: the router takes a
 * hyphen and exactly four characters at the end, and a 64-hex id 404s (KAN-1279).
 */
export function slugForCloudPrinter (printer: { id: string, name: string }): string {
  const words = slugify(withoutMachinePrefix(printer.name)).slice(0, MAX_WORDS_LENGTH).replace(/-+$/, '')
  if (isPrinterSlug(words)) return RESERVED_PREFIX.test(words) ? `p-${words}` : words
  const id4 = slugify(printer.id).replace(/-/g, '').slice(0, 4).padEnd(4, '0')
  return finish(words || 'printer', words ? hash4(printer.id) : id4)
}

/** A slug for any other printer: its name and a hash of its address. */
export function slugForAddress (name: string, apiUrl: string): string {
  let host = name
  if (!slugify(host) || /^fluidd$/i.test(host)) {
    try {
      host = new URL(apiUrl).hostname
    } catch {
      host = apiUrl
    }
  }
  return finish(host, hash4(apiUrl.replace(/\/+$/, '').toLowerCase()))
}

/** A name's words, and the serial suffix it ends in: "Maple · E5CA" is `maple` and `e5ca`; "Maple" has no suffix. */
function nameParts (name: string): { words: string, suffix: string } {
  const text = name.trim()
  const m = /^(.*?[a-z].*?)[\s·._-]+([0-9a-f]{4})$/i.exec(text)
  return m ? { words: slugify(m[1]), suffix: m[2].toLowerCase() } : { words: slugify(text), suffix: '' }
}

/** A name with its serial suffix taken off, for saying it in a sentence: "Maple · E5CA" is "Maple". */
export function plainName (name: string): string {
  const text = name.trim()
  return /^(.*?[a-z].*?)[\s·._-]+[0-9a-f]{4}$/i.exec(text)?.[1].trim() || text
}

/**
 * Whether two names are the same name: the same words, and the same serial suffix where both have one. "Maple" and
 * "Maple · E5CA" are, "Maple · E5CA" and "Maple · 1B2C" and "Maple Leaf" and "Maple" are not. A name is no identity:
 * it says only which printers to ask the person about.
 */
export function sameNameOnly (a: string, b: string): boolean {
  const x = nameParts(a)
  const y = nameParts(b)
  return !!x.words && x.words === y.words && (!x.suffix || !y.suffix || x.suffix === y.suffix)
}

/**
 * The address of a printer that is listed beside this browser under its own identity, when its name is also a saved
 * printer's (KAN-11383): its name and four characters of its id, so the two never share a page.
 */
export function slugForNearby (printer: { id: string, name: string }): string {
  return finish(slugify(withoutMachinePrefix(printer.name)) || 'printer', hash4(printer.id.toLowerCase()))
}
