import manifest from '@/assets/m1/m1-frame1.json'
import wideDark from '@/assets/m1/m1-frame1-wide-dark.jpg'
import wideLight from '@/assets/m1/m1-frame1-wide-light.jpg'
import tallDark from '@/assets/m1/m1-frame1-tall-dark.jpg'
import tallLight from '@/assets/m1/m1-frame1-tall-light.jpg'

/**
 * The live M1's first frame, rendered from the real scene (KAN-2126): the
 * same camera, framing, lighting, size and model as the live stage draws,
 * captured on a GPU by `npm run m1:placeholder` (e2e/tools/m1-placeholder.gen.ts)
 * and checked in with the model's hash (m1-frame1.json). The Overview's stage
 * shows it until the live M1 has drawn, so the swap is seamless.
 *
 * The live camera fits the whole machine to the stage (viewer.ts `fit`): on a
 * stage wider than the machine it is sized by the stage's height, on a
 * narrower one by its width, centred either way. Two renders cover both:
 * one on the Overview's desktop stage and one on a phone's, each in the
 * dark and the light theme (the stage's backdrop is the theme's). The one
 * whose shape is nearest the stage's is drawn, contained and centred, over
 * the same backdrop.
 */

export interface FrameOne {
  src: string;
  /** The stage's size it was rendered at, in CSS pixels. */
  width: number;
  height: number;
}

export type FrameOneTheme = 'dark' | 'light'
export type FrameOneKey = `${'wide' | 'tall'}-${FrameOneTheme}`

export interface FrameOneManifest {
  /** sha256 of src/assets/m1/m1-accurate.glb the frames were rendered from. */
  model: string;
  renders: Record<FrameOneKey, { file: string, width: number, height: number, dpr: number }>;
  /** The printer state rendered (the mock's preset), for whoever regenerates. */
  state: string;
}

export const FRAME_ONE_MANIFEST = manifest as FrameOneManifest

const SOURCES: Record<FrameOneKey, string> = { 'wide-dark': wideDark, 'wide-light': wideLight, 'tall-dark': tallDark, 'tall-light': tallLight }

const rendersFor = (theme: FrameOneTheme): FrameOne[] => (['wide', 'tall'] as const).map(shape => {
  const key: FrameOneKey = `${shape}-${theme}`
  const r = FRAME_ONE_MANIFEST.renders[key]
  return { src: SOURCES[key], width: r.width, height: r.height }
})

/** The render in this theme whose shape is nearest a stage of this size (by the log of the aspect ratios). */
export function frameOneFor (width: number, height: number, theme: FrameOneTheme = 'dark'): FrameOne {
  const renders = rendersFor(theme)
  if (!(width > 0) || !(height > 0)) return renders[0]
  const aspect = Math.log(width / height)
  let best = renders[0]
  for (const r of renders) {
    if (Math.abs(Math.log(r.width / r.height) - aspect) < Math.abs(Math.log(best.width / best.height) - aspect)) best = r
  }
  return best
}
