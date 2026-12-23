import { LIMITS, MODELS_OPEN_FEATURE, parseModelsOpen, type ModelsOpen } from './vendor/printer-client/bridge/protocol'

/**
 * Models handed to Slice (KAN-2191). A model dropped on a printer's page, or
 * picked with Upload, is the slicer's, not a file for the printer: Open Slice
 * holds the File objects here, /slice opens, and once the slicer is welcomed
 * it is sent them (printer-bridge/1's models.open, printer-client 0.5.0) and
 * they are let go, so a reload of /slice never adds them again. If /slice
 * can't hand them over (no slicer, or one that never says hello) they are let
 * go too, and the person is told to use the slicer's Add model. Held in this
 * page only: a model never leaves the person's computer except into the
 * slicer's frame.
 */

/**
 * The model files the slicer opens: its own list (muon3d-slicer
 * web/src/components/fileTypes.ts MODEL_EXTENSIONS: stl, obj, 3mf). A STEP
 * file is a model too (services/jobs/model.ts isModelFile), but the slicer
 * can't open one, so it is never promised to Slice.
 */
export const SLICER_MODEL_EXTENSIONS = ['stl', 'obj', '3mf'] as const

/** What Upload's picker takes besides G-code: the models Slice opens. */
export const MODEL_ACCEPT = SLICER_MODEL_EXTENSIONS.map(ext => `.${ext}`)

const SLICEABLE = new RegExp(`\\.(${SLICER_MODEL_EXTENSIONS.join('|')})$`, 'i')

/** Whether the slicer opens `name` (an STL, OBJ or 3MF). */
export function isSlicerModel (name: string): boolean {
  return SLICEABLE.test(name)
}

/**
 * How the slicer is to take the held models (KAN-12617): the filament to slice
 * them for, by its type or the name Control shows, and whether it then runs
 * its own Auto slice (lays them out, turns them, picks the settings, adds
 * supports and slices). Control works none of that out itself.
 */
export interface Preparation {
  filament: string;
  auto: boolean;
}

/** The feature of a slicer that takes models with a Preparation (prepared.ts): muon3d-slicer#93 and newer. */
export const MODELS_PREPARE_FEATURE = 'models.prepare'

let held: File[] = []
let heldHow: Preparation | null = null

/**
 * Why `files` can't go to Slice in one models.open, checked before any byte
 * is read: more than LIMITS.paths files, or more than LIMITS.uploadBytes in
 * all. Null: they can.
 */
export function holdProblem (files: readonly File[]): string | null {
  if (files.length > LIMITS.paths) {
    return `Slice opens at most ${LIMITS.paths} models at once, and these are ${files.length}. Open fewer at a time.`
  }
  const total = files.reduce((sum, file) => sum + file.size, 0)
  if (total > LIMITS.uploadBytes) {
    return `These models are ${Math.ceil(total / (1024 * 1024))} MiB together; Slice takes ${LIMITS.uploadBytes / (1024 * 1024)} MiB at once. Open fewer at a time.`
  }
  return null
}

/**
 * Holds `files` for the next /slice, with how the slicer is to take them (null:
 * it only opens them); the problem (holdProblem) instead when they can't go,
 * and nothing is held.
 */
export function holdModels (files: readonly File[], how: Preparation | null = null): string | null {
  const problem = holdProblem(files)
  held = problem ? [] : [...files]
  heldHow = problem ? null : how
  return problem
}

/** The models held for /slice. */
export function heldModels (): readonly File[] {
  return held
}

/** How the held models are to be taken, or null when they are only to be opened. */
export function heldPreparation (): Preparation | null {
  return heldHow
}

/** Lets the held models go. */
export function dropHeldModels (): void {
  held = []
  heldHow = null
}

/** Files that can't go to the slicer, and why, as the person is told it. */
export interface HandOverProblem {
  problem: string;
}

/**
 * What models.open carries for `files`: each name and its bytes. A problem
 * instead for a file that can't be read any more (moved, or changed since it
 * was chosen), or one the slicer would refuse by the rules both sides share.
 */
export async function modelsOpenData (files: readonly File[]): Promise<ModelsOpen | HandOverProblem> {
  const open: ModelsOpen = { files: [] }
  for (const file of files) {
    let bytes: ArrayBuffer
    try {
      bytes = await file.arrayBuffer()
    } catch {
      return { problem: `${file.name} can't be read any more. It may have been moved or changed since you chose it. Choose it again.` }
    }
    if (!bytes.byteLength) return { problem: `${file.name} is empty, so there is nothing to slice.` }
    if (!parseModelsOpen({ files: [{ name: file.name, bytes }] })) {
      return { problem: `Slice can't take a file called "${file.name}". Rename it and choose it again.` }
    }
    open.files.push({ name: file.name, bytes })
  }
  return open
}

/** The bridge as handOver needs it. */
export interface ModelsBridge {
  readonly connected: boolean
  readonly clientFeatures: readonly string[]
  modelsOpen (open: ModelsOpen): boolean
}

/** `sent-plain`: the slicer has the models, but is too old to take the chosen filament or to slice by itself. */
export type HandOver = 'none' | 'sent' | 'sent-plain' | 'not-taken' | HandOverProblem

/** Sends models with their Preparation; true once the slicer has them (prepared.ts sendPrepared). */
export type Prepare = (open: ModelsOpen, how: Preparation) => Promise<boolean>

/**
 * Sends the held models to a welcomed slicer and lets them go: `sent`, or
 * `not-taken` for a slicer that predates models.open, when the person must
 * add them with the slicer's Add model. A problem: a file that can't go, said
 * before anything is sent, or a slicer that never said it has them. `none`: nothing
 * held, or no slicer welcomed yet (they stay held), unless `giveUp`: then
 * there will be none (no slicer here, or it never said hello), and they are
 * let go as `not-taken`.
 *
 * Models held with a Preparation go by `prepare` to a slicer that lists
 * models.prepare. Ones it did not take are never sent the plain way after
 * that: it may have them all the same, and they would be on the plate twice.
 * An older slicer gets them the plain way (`sent-plain`).
 */
export async function handOverModels (bridge: ModelsBridge | null | undefined, giveUp = false, prepare?: Prepare): Promise<HandOver> {
  const files = held
  const how = heldHow
  if (!files.length) return 'none'
  if (!bridge?.connected) {
    if (!giveUp) return 'none'
    dropHeldModels()
    return 'not-taken'
  }
  dropHeldModels()
  if (!bridge.clientFeatures.includes(MODELS_OPEN_FEATURE)) return 'not-taken'
  const open = await modelsOpenData(files)
  if ('problem' in open) return open
  if (how && prepare && bridge.clientFeatures.includes(MODELS_PREPARE_FEATURE)) {
    if (await prepare(open, how)) return 'sent'
    return { problem: `Slice didn't answer about ${files.map(f => f.name).join(', ')}. If ${files.length === 1 ? "it isn't" : "they aren't"} on the plate, add ${files.length === 1 ? 'it' : 'them'} there with Add model.` }
  }
  if (!bridge.modelsOpen(open)) return 'not-taken'
  return how ? 'sent-plain' : 'sent'
}

/** What the person is told when the slicer has the models but can't slice them by itself. */
export function sliceYourselfText (names: readonly string[], filament: string, auto = true): string {
  const there = `${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} in Slice.`
  return auto
    ? `${there} This slicer can't slice by itself yet: check it says ${filament}, then press Slice.`
    : `${there} This slicer can't take your filament choice yet: choose ${filament} there.`
}

/** What the person is told when the models can't go to the slicer. */
export function addModelText (names: readonly string[]): string {
  return `This slicer can't take a model from here yet: add ${names.join(', ')} with Add model.`
}
