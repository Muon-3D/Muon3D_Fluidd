import type { Page } from '@playwright/test'

/** Whether this browser draws the live 3D printer at all; it needs WebGL 2. */
export const canDraw = (page: Page) => page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2')
  // Given back at once: one that is left behind is cleared away in the middle of what the test measures, and the page waits.
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return !!gl
})

/** Whether a graphics chip draws here, not the processor. Without one the page itself draws no live printer: the still picture stays. */
export const hasChip = (page: Page) => page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2')
  const info = gl?.getExtension('WEBGL_debug_renderer_info')
  const name = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : ''
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return !!gl && !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)
})
