import { httpClientActions } from '@/api/httpClientActions'

/** What a G-code file's header says about our slicer (KAN-9255). */
export interface MuonSlicerInfo {
  /** The slicer's version and build, as written: `0.1.0 (abc123)`. */
  version: string;
}

/** How much of the file's start is read: the slicer writes its notes at the top. */
export const HEADER_BYTES = 32 * 1024

/**
 * Reads our slicer's mark from the head of a G-code file. Muon Slicer writes
 * `; muon_slicer_version = <version> (<build>)` among its `muon_*` header lines
 * (muon3d-slicer: shared/outputHeader.ts, docs/OUTPUT-FILENAMES.md). Anything
 * else (OrcaSlicer, PrusaSlicer, a file with no such line) is null. It says
 * nothing about whether a file is safe for a printer.
 */
export function parseMuonSlicerHeader (head: string): MuonSlicerInfo | null {
  const version = /^[ \t]*;[ \t]*muon_slicer_version[ \t]*=[ \t]*(.*?)[ \t]*$/m.exec(head)
  return version ? { version: version[1] } : null
}

const cache = new Map<string, MuonSlicerInfo | null>()

/**
 * The file's slicer mark, from a small Range read of its head; null when it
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
