const [DARK, LIGHT, DARK_LOW, LIGHT_LOW] = [
  new URL('../../../assets/m1/m1-stage-dark.webp', import.meta.url).href,
  new URL('../../../assets/m1/m1-stage-light.webp', import.meta.url).href,
  new URL('../../../assets/m1/m1-stage-print-dark.webp', import.meta.url).href,
  new URL('../../../assets/m1/m1-stage-print-light.webp', import.meta.url).href
]

/**
 * The still pictures that stand where the live M1 will be drawn (StageStill.vue, tools/m1-stage-stills.mjs). They are wider than
 * any stage, and as high as one on which the height decides how large the machine is. On a narrower one it is as much smaller
 * as in the live view (framing.ts), which takes over without a jump: the picture's height is min(the stage's height, its width x this).
 */
export const STILL_HEIGHT = { idle: 1.385, print: 1.025 }

/** The same as CSS, inside a box whose container-type is size. */
export const stillHeight = (print: boolean) => `min(100cqh, ${print ? STILL_HEIGHT.print : STILL_HEIGHT.idle} * 100cqw)`

/** With a print the live view looks from lower down. */
export const stillPicture = (dark: boolean, print: boolean) => print ? (dark ? DARK_LOW : LIGHT_LOW) : (dark ? DARK : LIGHT)
