import type Vue from 'vue'
import { SocketActions } from '@/api/socketActions'
import {
  colourName,
  filamentSensed,
  loadedChoice,
  materialChoices,
  materialsFrom,
  normaliseColour,
  savedMaterialColour,
  savedMaterialName
} from '@/services/control/model'
import type { TemperaturePreset } from '@/store/config/types'
import getFilePaths from '@/util/get-file-paths'
import { printerNameParts } from '@/util/printer-name'

export type PreprintKey = 'plate' | 'material' | 'clean'

export interface PreprintItem {
  key: PreprintKey;
  title: string;
  line: string;
}

export interface PreprintLoaded {
  loaded: boolean;
  name: string | null;
  colour: string | null;
}

export interface PreprintOptions {
  printer: string;
  file: string;
  estimate: string | null;
  wants: string | null;
  /** The colour the file was sliced for (a swatch beside "The file wants"), if it says. */
  wantsColour?: string | null;
  loaded: PreprintLoaded;
}

export type MaterialMatch = 'match' | 'mismatch' | 'none' | 'unknown'

export interface MaterialWords {
  left: string;
  middle: string;
  right: string;
  tone: 'success' | 'warning' | 'muted';
  question: string;
}

/** How long preprintFor waits for file metadata before falling back to wants: null. */
export const METADATA_WAIT_MS = 1500

/** The three pre-print checks, in order, with the exact Control wording (R-152, E15). */
export const PREPRINT_ITEMS: PreprintItem[] = [
  {
    key: 'plate',
    title: 'Plate clear',
    line: 'Nothing from the last print is left on the plate.'
  },
  {
    key: 'material',
    title: 'Correct material loaded',
    line: 'Check the spool in the printer is the one this file was sliced for.'
  },
  {
    key: 'clean',
    title: 'Plate clean',
    line: 'No dust, oil or glue. Wipe it with isopropyl alcohol if you are unsure.'
  }
]

let hintCount = 0

export function nextPreprintHintId (): string {
  return `preprint-hint-${++hintCount}`
}

export function preprintHint (ready: boolean, action: string): string {
  return ready
    ? 'All three are ticked. You are good to go.'
    : `${action} turns on when all three are ticked.`
}

/** Fresh checklist state: nothing is ever ticked for the person. */
export function emptyPreprintTicks (): Record<PreprintKey, boolean> {
  return { plate: false, material: false, clean: false }
}

export const emptyPreprint = emptyPreprintTicks

/** Tri-state of "Confirm all": false when none, mixed when one or two, true when all three. */
export function allState (t: Record<PreprintKey, boolean>): true | false | 'mixed' {
  const count = (t.plate ? 1 : 0) + (t.material ? 1 : 0) + (t.clean ? 1 : 0)
  if (count === 3) return true
  if (count === 0) return false
  return 'mixed'
}

/** Activating "Confirm all" ticks all three when false or mixed, and unticks all three when true. */
export function toggleAll (t: Record<PreprintKey, boolean>): Record<PreprintKey, boolean> {
  const next = allState(t) !== true
  return { plate: next, material: next, clean: next }
}

/**
 * First entry of the sliced file's `filament_type` metadata, split on `;`, trimmed.
 * Missing or empty returns null.
 */
export function wantsFrom (meta: { filament_type?: string } | undefined): string | null {
  const raw = meta?.filament_type
  if (typeof raw !== 'string') return null
  const first = raw.split(';')[0]?.trim()
  return first || null
}

/** The colour the file was sliced for, "#RRGGBB" from its first filament colour, else null. */
export function wantsColourFrom (meta: { filament_colors?: unknown, filament_colour?: unknown } | undefined): string | null {
  const raw = meta?.filament_colors ?? meta?.filament_colour
  const first = Array.isArray(raw) ? raw[0] : raw
  return normaliseColour(typeof first === 'string' ? first.split(';')[0].trim() : null)
}

/** Whether what is loaded matches what the file wants. */
export function materialMatch (
  wants: string | null,
  loaded: { loaded: boolean, name: string | null }
): MaterialMatch {
  if (!loaded.loaded) return 'none'
  const want = wants?.trim() || ''
  const have = loaded.name?.trim() || ''
  if (!want || !have) return 'unknown'
  return want.toLowerCase() === have.toLowerCase() ? 'match' : 'mismatch'
}

function loadedChip (loaded: { name: string | null, colour?: string | null }): string {
  const name = loaded.name?.trim()
  if (!name) return 'Not set'
  const colour = loaded.colour ? colourName(loaded.colour) : ''
  if (colour && colour !== 'Custom colour') return `${name} · ${colour.toLowerCase()}`
  return name
}

/** The words and tone for the material comparison row (spec 2.1). */
export function materialWords (
  wants: string | null,
  loaded: { loaded: boolean, name: string | null, colour?: string | null }
): MaterialWords {
  const cleanWants = wants?.trim() || null
  const right = cleanWants ? `${cleanWants} · any colour` : 'Not in the file'
  const question = cleanWants ? `Is ${cleanWants} loaded?` : 'Is the right material loaded?'
  const match = materialMatch(cleanWants, loaded)

  if (match === 'match') {
    return {
      left: loadedChip(loaded),
      middle: 'Matches',
      right,
      tone: 'success',
      question
    }
  }
  if (match === 'mismatch') {
    return {
      left: loadedChip(loaded),
      middle: "Doesn't match",
      right,
      tone: 'warning',
      question
    }
  }
  if (match === 'none') {
    return {
      left: 'Nothing loaded',
      middle: 'Load it first',
      right,
      tone: 'warning',
      question
    }
  }
  return {
    left: loadedChip(loaded),
    middle: 'Check by eye',
    right,
    tone: 'muted',
    question
  }
}

/** "about 45 min" or "about 1 h 30 min" from `estimated_time` in seconds, else null. */
export function formatEstimate (seconds: number | null | undefined): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return `about ${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `about ${h} h ${m} min` : `about ${h} h`
}

export const estimateFrom = formatEstimate

/** Reads what is loaded from the store using the same rule as ControlMixin. */
export function loadedFromStore (store: Vue['$store']): PreprintLoaded {
  const printerState = store?.state?.printer?.printer ?? {}
  const savesMaterial = 'save_variables' in printerState
  const presets = (store?.getters?.['config/getTempPresets'] as TemperaturePreset[] | undefined) ?? []
  const choices = materialChoices(materialsFrom(presets))
  const rawName = savesMaterial
    ? savedMaterialName(printerState.save_variables?.variables)
    : (store?.state?.config?.uiSettings?.general?.loadedMaterial as string | null | undefined) ?? null
  const choice = loadedChoice(choices, rawName)
  const colour = savesMaterial
    ? savedMaterialColour(printerState.save_variables?.variables)
    : normaliseColour(store?.state?.config?.uiSettings?.general?.loadedMaterialColour)
  const name = choice?.name ?? null
  const sensed = filamentSensed(printerState)
  return {
    loaded: sensed ?? !!name,
    name,
    colour
  }
}

interface FileMetaLike {
  filament_type?: string;
  filament_colors?: unknown;
  estimated_time?: number;
  slicer?: string;
}

function readMeta (vm: Vue, filename: string): Promise<FileMetaLike | undefined> {
  const clean = filename.replace(/^\/+/, '')
  const { filename: name, rootPath } = getFilePaths(clean, 'gcodes')
  const getFile = () => vm.$store?.getters?.['files/getFile']?.(rootPath, name) as FileMetaLike | undefined
  const existing = getFile()
  if (existing && (existing.filament_type !== undefined || existing.estimated_time !== undefined)) {
    return Promise.resolve(existing)
  }
  if (typeof SocketActions.serverFilesMetadata !== 'function') {
    return Promise.resolve(existing)
  }

  return new Promise(resolve => {
    let settled = false
    let unsub: (() => void) | null = null
    const finish = (meta?: FileMetaLike) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      unsub?.()
      resolve(meta ?? getFile())
    }
    const timer = setTimeout(() => finish(), METADATA_WAIT_MS)
    if (typeof vm.$store?.subscribe === 'function') {
      unsub = vm.$store.subscribe((mutation: { type: string, payload?: any }) => {
        if (mutation.type !== 'files/setFileUpdate') return
        const p = mutation.payload
        if (p?.paths?.rootPath === rootPath && p?.paths?.filename === name) {
          finish(getFile() ?? p.file)
        }
      })
    }

    // Same pattern as SpoolSelectionDialog.vue: populate a subdirectory if missing,
    // then request the file's metadata and wait at most 1500 ms for it.
    if (!existing && clean.includes('/')) {
      SocketActions.serverFilesGetDirectory?.('gcodes', rootPath)
    }
    SocketActions.serverFilesMetadata(clean)
  })
}

/**
 * Builds the `preprint` option for `$confirm` from the store and file metadata.
 */
export async function preprintFor (vm: Vue, filename: string): Promise<PreprintOptions> {
  const clean = filename.replace(/^\/+/, '')
  const { filename: baseName } = getFilePaths(clean, 'gcodes')
  const meta = await readMeta(vm, clean)
  const rawPrinter = (vm.$store?.getters?.['config/getDisplayName'] as string | undefined) ?? ''
  const printer = printerNameParts(rawPrinter).name || 'the printer'
  return {
    printer,
    file: baseName || clean,
    estimate: formatEstimate(meta?.estimated_time),
    wants: wantsFrom(meta),
    wantsColour: wantsColourFrom(meta),
    loaded: loadedFromStore(vm.$store)
  }
}
