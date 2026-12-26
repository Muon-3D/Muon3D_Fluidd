/**
 * Whether a printer's Camera tab shows before the printer has said which cameras it has (KAN-13414). The list comes a
 * moment after the page, and is gone while the connection is: the tab stays as this printer's last answer left it, so it
 * neither flashes up nor drops out. One never asked has no tab until it answers.
 */
const KEY = 'muon3d.cameraTab'

function read (): Record<string, string> {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return all && typeof all === 'object' ? all : {}
  } catch {
    return {}
  }
}

/** The camera the tab led to last time, or null: none, or not known. */
export function lastCamera (slug: string | null): string | null {
  const uid = slug ? read()[slug] : undefined
  return typeof uid === 'string' ? uid : null
}

export function keepCamera (slug: string | null, uid: string | null): void {
  if (!slug || lastCamera(slug) === uid) return
  const all = read()
  if (uid === null) delete all[slug]
  else all[slug] = uid
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch { /* no storage: the tab waits for the list each time */ }
}
