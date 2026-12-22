/**
 * Where /design finds Muon3D Design: VUE_MUON_DESIGN_URL, the URL of its
 * embed.html (`/design/embed.html` beside this page by default). Looked for
 * once, as the slicer is (slicerUrl.ts): Open in Design is offered only where
 * it is found.
 */
import Vue from 'vue'
import { checkSlicer, slicerUrl } from '@/services/slicer-bridge/slicerUrl'
import type { LibraryItem } from '@/services/library/api'

export const DEFAULT_DESIGN_URL = '/design/embed.html'

export function designUrl (configured: string | undefined, base: string): URL | null {
  return slicerUrl((configured ?? '').trim() || DEFAULT_DESIGN_URL, base)
}

export const configuredDesignUrl = (): URL | null =>
  designUrl(import.meta.env.VUE_MUON_DESIGN_URL, window.location.href)

export type DesignPresence = 'unknown' | 'present' | 'absent'

export const designPresence = Vue.observable({ state: 'unknown' as DesignPresence })

let probe: Promise<boolean> | null = null

export function probeDesign (url: URL | null = configuredDesignUrl(), pageOrigin = window.location.origin, fetchImpl: typeof fetch = (...args) => window.fetch(...args)): Promise<boolean> {
  if (!probe) {
    // The embed page carries the same frame-host meta tag the slicer's does.
    probe = checkSlicer(url, pageOrigin, fetchImpl).then((present) => {
      designPresence.state = present ? 'present' : 'absent'
      return present
    })
  }
  return probe
}

/** Forgets the probe (tests). */
export function resetDesignProbe () {
  probe = null
  designPresence.state = 'unknown'
}

/** Whether an item has something Design can edit or import. */
export function canOpenInDesign (item: Pick<LibraryItem, 'format' | 'project_format' | 'cad_source_file_id'>): boolean {
  return !!item.cad_source_file_id || ['m3dd', 'step'].includes(String(item.project_format ?? item.format))
}
