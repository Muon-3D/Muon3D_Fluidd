import Vue from 'vue'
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
/** How many files' answers are kept: the oldest go first, so a long session doesn't grow it. */
const KEPT = 200

function keep (key: string, info: MuonSlicerInfo | null) {
  cache.delete(key)
  cache.set(key, info)
  if (cache.size > KEPT) cache.delete(cache.keys().next().value as string)
}
const pending = new Set<string>()
/** Bumped when a read ends, so what read `muonSlicerInfo` is drawn again. */
const seen = Vue.observable({ reads: 0 })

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
    keep(key, info)
    return info
  } catch {
    // Remembered as none, so a file the printer won't send is not asked again until it changes.
    keep(key, null)
    return null
  }
}

/**
 * The file's slicer mark for a template or computed: what is known now (null
 * until the read ends, and for a file with none), starting the read the first
 * time it is asked; `reading` says the read hasn't ended, so a caller shows no
 * warning yet. The same answer for Jobs' list, its detail and the pre-print
 * dialog, kept per file and change time, so none of them flickers.
 */
export function muonSlicerRead (path: string, modified: number): { info: MuonSlicerInfo | null, reading: boolean } {
  // Read, so a computed that asks is drawn again when a read ends.
  if (seen.reads < 0) return { info: null, reading: false }
  const key = `${path}@${modified}`
  if (!cache.has(key) && !pending.has(key)) {
    pending.add(key)
    readMuonSlicerInfo(path, modified).then(() => {
      pending.delete(key)
      seen.reads++
    })
  }
  return { info: cache.get(key) ?? null, reading: !cache.has(key) }
}

export function muonSlicerInfo (path: string, modified: number): MuonSlicerInfo | null {
  return muonSlicerRead(path, modified).info
}
