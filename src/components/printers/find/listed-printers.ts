import { mdnsHostFromName } from '@/services/muon-cloud/local-route'
import type { PrintersPage, PrinterTile } from '@/services/printers-page/model'

function host (value: string): string {
  try {
    const url = new URL(value.includes('://') ? value : `http://${value}`)
    return url.hostname.toLowerCase().replace(/\.$/, '').replace(/\.local$/, '')
  } catch {
    return ''
  }
}

function identity ({ entry, key }: PrinterTile) {
  const { lan, nearby, saved, cloud, beside } = entry
  const id = entry.endpointId ?? cloud?.id ?? beside?.printerId ?? lan?.endpointId ?? nearby?.endpointId
  const hosts = [
    entry.host, lan?.host, lan?.mdnsHost, ...(lan?.aliases ?? []),
    cloud?.secure_name, beside?.secureName, nearby?.localName,
    ...saved.flatMap(s => [s.mdnsHost, s.apiUrl]),
    // The factory name contains the serial suffix. An owner's display name alone isn't an identity.
    mdnsHostFromName(entry.name), mdnsHostFromName(nearby?.localName), mdnsHostFromName(lan?.name)
  ].flatMap(value => value ? [host(value)] : []).filter(Boolean)
  // What the printer itself answers when asked about the account link: it has none.
  const unlinked = ['unlinked', 'code', 'offer', 'failed', 'unsupported'].includes(lan?.link?.phase ?? '')
  return { key, id: id?.trim().toLowerCase(), serial: lan?.serial?.trim().toLowerCase(), hosts, inAccount: !!cloud, unlinked }
}

/** Capture values before the popup starts discovery. Nearby is rebuilt while the popup is open. */
export function listedPrinters (page: PrintersPage) {
  return [...page.groups.flatMap(g => g.tiles), ...page.offline, ...page.other, ...page.found].map(identity)
}

export function alreadyListed (listed: ReturnType<typeof listedPrinters>, tile: PrinterTile): boolean {
  const candidate = identity(tile)
  return listed.some(known => {
    // A reassigned LAN address must not hide a different printer.
    if (known.id && candidate.id) return known.id === candidate.id
    if (known.serial && candidate.serial) return known.serial === candidate.serial
    if (known.key === candidate.key) return true
    // Two local names that differ are two printers, whatever address one of them had before. A secure name is no local
    // name: an account printer renamed, and found on the network by its factory name, is still one.
    const address = (h: string) => /^[\d.]+$|:/.test(h)
    const names = (hosts: string[]) => hosts.filter(h => !address(h) && !h.includes('.'))
    const [mine, theirs] = [names(known.hosts), names(candidate.hosts)]
    const shared = mine.some(h => theirs.includes(h))
    if (mine.length && theirs.length && !shared) return false
    // A printer in the account is linked, so one that says it isn't, at an address the first had, is another.
    if (known.inAccount && candidate.unlinked && !shared) return false
    // A printer that has an id says so: one found without it, where only an address is known of the first, is another.
    const addressOnly = known.hosts.every(h => address(h) || !h.includes('.'))
    if (known.id && !candidate.id && candidate.serial && addressOnly) return shared
    return known.hosts.some(h => candidate.hosts.includes(h))
  })
}
