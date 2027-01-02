/** Logs are downloaded, not opened: they run to megabytes. */
import { PRODUCT_FULL } from '@/services/suite/product-name'
export function downloadsOnly (root: string): boolean {
  return root === 'logs'
}

/** The order Files lists its folders in: the printer's own first. */
export function orderRoots (roots: string[]): string[] {
  const first = ['config', 'calibration', 'defaults', 'logs', 'docs']
  const rank = (r: string) => (first.includes(r) ? first.indexOf(r) : first.length)
  return [...roots].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

const TEXT = /\.(cfg|conf|txt|md|json|ya?ml|ini|py|sh|log|csv|toml)$/i

/** Opened in the editor: text files under 2 MB. The rest download. */
export function opensInEditor (name: string, size: number): boolean {
  return TEXT.test(name) && size <= 2_000_000
}

/** What a tap on a file does in Files: open it, or download it (logs, big files, non-text). */
export function tapDownloads (root: string, name: string, size: number): boolean {
  return downloadsOnly(root) || !opensInEditor(name, size)
}

/**
 * What restarting after a save stops, and what happens now. Klipper's file is saved in every state, and then the System
 * page asks whether to restart (KAN-15328), so nothing is promised for later (KAN-15342). The other services' Save and
 * restart is not offered during a print.
 */
export function restartNote (service: string | null, printerName: string, state: 'printing' | 'paused' | 'idle'): string {
  if (!service) return ''
  const what = service === 'klipper' ? 'Klipper' : service === 'moonraker' ? 'Moonraker' : service
  if (service !== 'klipper') return `Saving and restarting restarts ${what}.`
  if (state === 'printing') return `Save the file now. ${PRODUCT_FULL} then asks whether to restart Klipper during the print.`
  if (state === 'paused') return `Save the file now. ${PRODUCT_FULL} then asks whether to restart Klipper while the print is paused.`
  return `Restarting Klipper stops a print. ${printerName} isn't printing, so it's safe now.`
}

/** "1 line changed in printer.cfg.", or that there is nothing to write. */
export function linesChanged (lines: number, filename: string): string {
  return lines > 0 ? `${lines} ${lines === 1 ? 'line' : 'lines'} changed in ${filename}.` : `${filename} has no changes to write.`
}

/** Lines that differ between what's saved and what's in the editor, counted simply line by line. */
export function changedLines (saved: string, edited: string): number {
  const a = saved.split('\n')
  const b = edited.split('\n')
  let changed = Math.abs(a.length - b.length)
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) changed++
  return changed
}
