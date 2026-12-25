// Its own file, so that the Upload button can name them without the slicer's whole protocol behind it (KAN-13770).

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
