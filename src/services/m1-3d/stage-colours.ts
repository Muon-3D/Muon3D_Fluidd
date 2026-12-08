/**
 * The 3D preview's backdrop: one flat colour, the same as the Muon slicer's
 * (slicer.muon3d.com): #101719 on the dark theme, #eef2f2 on the light one.
 * muon3d.scss carries it as --m3d-preview-bg per theme; these are the
 * fallbacks for a page that has no theme yet.
 */
export const PREVIEW_BG_DARK = '#101719'
export const PREVIEW_BG_LIGHT = '#eef2f2'

/** The stage's three gradient stops, middle out. Flat, so all three are the slicer's colour. */
export function stageColours (el: Element): [string, string, string] {
  const bg = getComputedStyle(el).getPropertyValue('--m3d-preview-bg').trim() || PREVIEW_BG_LIGHT
  return [bg, bg, bg]
}
