/**
 * Whether an address is a literal in a private or link-local range. Its own module so that known-addresses (which
 * activate.ts imports) does not import direct-address, which imports activate.
 */
function privateV4 (a: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a)
  if (!m) return false
  // No leading zeros ('010.0.0.1' is read as octal by some parsers) and no octet above 255.
  if (m.slice(1).some(x => Number(x) > 255 || (x.length > 1 && x.startsWith('0')))) return false
  const [o1, o2] = m.slice(1).map(Number)
  return o1 === 10 || (o1 === 172 && o2 >= 16 && o2 <= 31) || (o1 === 192 && o2 === 168) || (o1 === 169 && o2 === 254) ||
    // A provider's shared range (RFC 6598), which some networks hand out: local to the printer and to Chrome (KAN-13413).
    (o1 === 100 && o2 >= 64 && o2 <= 127)
}

function privateV6 (a: string): boolean {
  if (!/^[0-9a-f:]+$/i.test(a) || !a.includes(':') || a.length > 39) return false
  const first = a.split(':')[0].padStart(4, '0').toLowerCase()
  if (!/^[0-9a-f]{4}$/.test(first)) return false
  const n = parseInt(first, 16)
  // fc00::/7 and fe80::/10
  return (n & 0xfe00) === 0xfc00 || (n & 0xffc0) === 0xfe80
}

/** Whether `a` is a literal address in a private or link-local range. Names are never private addresses. */
export function isPrivateAddress (a: unknown): a is string {
  return typeof a === 'string' && (privateV4(a) || privateV6(a))
}

/**
 * An M1's own address on its own hotspot (NetworkManager's shared mode: the one that shares is always .1). A Linux laptop
 * shares the same way, and a printer that joined it has another number there: that one is on this network (KAN-13413).
 */
export const OWN_HOTSPOT = '10.42.0.1'

/** Whether `host` is an address on an M1's own hotspot. */
export function isOwnHotspot (host: string | null | undefined): boolean {
  return host === OWN_HOTSPOT
}
