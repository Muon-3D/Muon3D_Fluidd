export interface HostConfigLike {
  hosted?: boolean
  blacklist?: readonly string[]
}

/**
 * The page's own address as a printer, when the page may be one: not a
 * hosted console, and not a blacklisted host such as app.muon3d.com. A
 * console's own origin answers `/server/info` with something, and any answer
 * counts in `answersWithin`, so a hosted page must never be offered.
 */
export const ownEndpoint = (
  hostConfig?: HostConfigLike | null,
  loc: { protocol: string, host: string, hostname: string } = document.location
): string | null => {
  if (hostConfig?.hosted) return null
  const hostname = loc.hostname.toLowerCase()
  const blacklist = hostConfig && Array.isArray(hostConfig.blacklist) ? hostConfig.blacklist : []
  if (blacklist.some(s => s.toLowerCase() === hostname)) return null
  return `${loc.protocol}//${loc.host}`
}
