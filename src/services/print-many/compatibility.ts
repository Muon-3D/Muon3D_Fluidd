/**
 * Pickability, model/setup compatibility, and bridge progress/result mapping
 * for the slicer's multi-printer picker (`PrintToPrintersDialog.vue`).
 */
import type { PrinterTile } from '@/services/printers-page/model'
import { pickable, type PickIntent, type Pickability } from '@/services/printers-page/pick'
import { fitText, sameModel, setupFit } from '@/services/library/fit'
import { shortModel } from '@/services/library/format'
import type { ErrorKind } from '@/services/slicer-bridge/vendor/printer-client/errors/kinds'
import {
  LIMITS,
  type ManyPhase,
  type ManyPrinterResult,
  type ManyProgress,
  type ManySummary
} from '@/services/slicer-bridge/vendor/printer-client/bridge/protocol'
import { printAccess } from './access'
import type { SendErrorKind, SendResult, SendStep } from './send'

export interface TileLoadedFacts {
  nozzleMm: number | null;
  material: string | null;
}

/** The printer's model string when known, else null. */
export function tilePrinterModel (tile: PrinterTile): string | null {
  const model = tile.entry.cloud?.model ?? tile.entry.foreign?.record.model ?? null
  return typeof model === 'string' && model.trim() ? model.trim() : null
}

/**
 * Whether `tile` can be picked for `intent` and `summary`:
 * - access check (`printAccess`: viewer shares refused)
 * - state check (`pickable`: ready, or printing/paused for Queue/Upload)
 * - model check (`summary.printerModel`: unknown either side allowed; mismatch -> "Sliced for ‹model›")
 */
export function tilePickability (
  tile: PrinterTile,
  intent: PickIntent,
  summary: ManySummary
): Pickability {
  const access = printAccess(tile.entry)
  if (!access.ok) return { ok: false, reason: access.reason }

  const base = pickable(tile, intent)
  if (!base.ok) return base

  const sliceModel = summary.printerModel?.trim() || null
  const printerModel = tilePrinterModel(tile)
  if (tile.entry.foreign) {
    if (sliceModel && (!printerModel || !sameModel(printerModel, sliceModel))) {
      return { ok: false, reason: `Sliced for ${shortModel(sliceModel)}` }
    }
    return { ok: false, reason: 'Open this printer to send to it' }
  }
  if (sliceModel && printerModel && !sameModel(printerModel, sliceModel)) {
    return { ok: false, reason: `Sliced for ${shortModel(sliceModel)}` }
  }

  return { ok: true, reason: null }
}

/**
 * Warning line shown on a pickable tile when its loaded nozzle or material
 * differs from the slice summary (uses `setupFit` / `fitText`). Returns null
 * when everything matches or either side is unknown.
 */
export function tileWarning (
  summary: ManySummary,
  loaded: TileLoadedFacts
): string | null {
  const checkNozzle = typeof summary.nozzleMm === 'number' && summary.nozzleMm > 0 &&
    typeof loaded.nozzleMm === 'number' && loaded.nozzleMm > 0
  const sliceMaterial = summary.material?.trim() || null
  const loadedMaterial = loaded.material?.trim() || null
  const checkMaterial = !!sliceMaterial && !!loadedMaterial

  if (!checkNozzle && !checkMaterial) return null

  const fit = setupFit(
    {
      file_id: '',
      printer_model: summary.printerModel ?? '',
      nozzle_mm: checkNozzle ? summary.nozzleMm! : 0,
      material: checkMaterial ? sliceMaterial! : '',
      print_seconds: summary.seconds ?? null,
      filament_g: null
    },
    {
      online: true,
      model: null,
      nozzleMm: checkNozzle ? loaded.nozzleMm : null,
      material: checkMaterial ? loadedMaterial : null
    }
  )
  return fit.kind === 'nozzle' || fit.kind === 'material' ? fitText(fit).label : null
}

function clampByteCount (value: number | null, max: number): number | null {
  if (value === null || !Number.isFinite(value)) return null
  return Math.max(0, Math.min(max, Math.round(value)))
}

/** Maps a `sendMany` / `sendOne` step to a protocol `ManyProgress` payload. */
export function toManyProgress (key: string, name: string, step: SendStep): ManyProgress {
  let phase: ManyPhase
  let total: number | null = null
  let sent: number | null = null

  switch (step.phase) {
    case 'checking':
      phase = 'waiting'
      break
    case 'uploading':
      phase = 'uploading'
      total = clampByteCount(step.total, LIMITS.uploadBytes)
      sent = clampByteCount(step.sent, total ?? LIMITS.uploadBytes)
      break
    case 'starting':
      phase = 'starting'
      break
    case 'queuing':
      phase = 'queueing'
      break
    case 'done':
      phase = step.result.outcome === 'failed' ? 'failed' : 'done'
      break
  }

  return { key, name, phase, sent, total }
}

function mapSendErrorKind (kind: SendErrorKind): ErrorKind {
  switch (kind) {
    case 'offline': return 'offline'
    case 'lost':
    case 'bluetooth-lost': return 'lost'
    case 'forbidden': return 'denied'
    case 'unconfirmed': return 'timeout'
    case 'cancelled': return 'cancelled'
    case 'refused': return 'printer'
  }
}

/** Maps a `SendResult` to a protocol `ManyPrinterResult`. */
export function toManyPrinterResult (result: SendResult): ManyPrinterResult {
  const out: ManyPrinterResult = {
    key: result.key,
    name: result.name,
    outcome: result.outcome
  }
  if (result.outcome === 'failed' && result.error) {
    out.error = {
      kind: mapSendErrorKind(result.error.kind),
      message: result.error.message || result.reason || 'Failed'
    }
  }
  return out
}
