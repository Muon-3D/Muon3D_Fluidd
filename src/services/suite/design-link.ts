/**
 * The Design tab (KAN-13416): Muon3D Design, opened for the printer on the page.
 *
 * Off unless Control is built with VITE_CONTROL_DESIGN_TAB=true. design.muon3d.com serves another Design until the
 * SolidCraft one replaces it, and the tab must never lead to that one: turn it on only once that has happened.
 *
 * Design is told what a part is drawn for: the printer's name, its bed and its nozzle. They go after the `#`, which a
 * browser sends to no server. Never the printer's key, its address or anything about the account: the link needs none.
 */
const DESIGN_URL = 'https://design.muon3d.com/'

export interface DesignPrinter {
  name: string;
  bed?: { minX: number, minY: number, maxX: number, maxY: number };
  nozzle?: number;
}

export function designTabEnabled (): boolean {
  return import.meta.env.VITE_CONTROL_DESIGN_TAB === 'true'
}

const size = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

export function designLink (printer: DesignPrinter): string {
  const facts = new URLSearchParams()
  // With no name of its own a printer goes by its address: that is left out.
  const name = printer.name.trim()
  if (name && !/^\[|:|\.local$|^\d{1,3}(\.\d{1,3}){3}$|\.[a-z]{2,}$/i.test(name)) facts.set('printer', name.slice(0, 80))
  const x = printer.bed && printer.bed.maxX - printer.bed.minX
  const y = printer.bed && printer.bed.maxY - printer.bed.minY
  if (size(x) && size(y)) facts.set('bed', `${Math.round(x)}x${Math.round(y)}`)
  if (size(printer.nozzle)) facts.set('nozzle', String(printer.nozzle))
  const text = facts.toString()
  return text ? `${DESIGN_URL}#${text}` : DESIGN_URL
}
