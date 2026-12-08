import { httpClientActions } from '@/api/httpClientActions'

/** What a G-code file's header says about our slicer (KAN-9255). */
export interface MuonSlicerInfo {
  /** The slicer's version, from `; muon_slicer_version = ...`. */
  version: string;
  /** `; muon_printer_settings` names an M1 preset. */
  m1: boolean;
}

/** How much of the file's start is read: the slicer's notes come first. */
export const HEADER_BYTES = 32 * 1024

/**
 * Reads our slicer's marks from the head of a G-code file:
 * `; muon_slicer_version = 1.2.0` says Muon Slicer made it, and
 * `; muon_printer_settings = Muon3D M1 0.4 nozzle` that it was set up for an M1.
 * Anything else (OrcaSlicer, PrusaSlicer, a file with no notes) is null.
 */
export function parseMuonSlicerHeader (head: string): MuonSlicerInfo | null {
  const version = /^[ \t]*;[ \t]*muon_slicer_version[ \t]*=[ \t]*(.*?)[ \t]*$/m.exec(head)
  if (!version) return null
  const settings = /^[ \t]*;[ \t]*muon_printer_settings[ \t]*=[ \t]*(.*?)[ \t]*$/m.exec(head)
  return { version: version[1], m1: !!settings && /\bm1\b/i.test(settings[1]) }
}

const cache = new Map<string, MuonSlicerInfo | null>()

/**
 * The file's slicer marks, from a small Range read of its head; null when it
 * has none or the printer would not send it. Kept per file and change time,
 * so choosing a job again does not read it again.
 */
export async function readMuonSlicerInfo (path: string, modified: number): Promise<MuonSlicerInfo | null> {
  const key = `${path}@${modified}`
  if (cache.has(key)) return cache.get(key) ?? null
  try {
    const response = await httpClientActions.serverFilesGet<string>(`gcodes/${path}`, {
      headers: { Range: `bytes=0-${HEADER_BYTES - 1}` },
      responseType: 'text',
      transformResponse: [v => v]
    })
    // A server that ignores Range sends the whole file: only its head counts.
    const info = parseMuonSlicerHeader(String(response.data ?? '').slice(0, HEADER_BYTES))
    cache.set(key, info)
    return info
  } catch {
    return null
  }
}
