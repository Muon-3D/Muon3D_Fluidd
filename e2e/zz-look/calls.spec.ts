/** What each draw costs the first time, without a graphics chip: the preview drawn on the page itself, every draw waited for. */
import { test } from '../fixtures'
test.use({ webgl: true, viewport: { width: 670, height: 563 } })
test('calls', async ({ page }) => {
  await page.addInitScript(() => {
    const P = WebGL2RenderingContext.prototype as any
    const w = window as any
    w.__calls = []
    const names = new WeakMap<object, string>()
    let now = ''
    const link = P.linkProgram; let n = 0
    P.linkProgram = function (p: WebGLProgram) { const src = (this.getAttachedShaders(p) as WebGLShader[]).map(s => this.getShaderSource(s)).join('\n'); names.set(p, `${++n}:${/uGlowScreen/.test(src) ? 'body' : /uFilled/.test(src) ? 'hose' : /uDoubt/.test(src) ? 'thing' : /uHalo/.test(src) ? 'room' : /uBead/.test(src) ? 'path' : /uPic/.test(src) ? 'kept' : /uWarm/.test(src) ? 'glass' : /uSharp/.test(src) ? 'spot' : /uFat/.test(src) ? 'halo?' : `? ${src.length}`}`); return link.call(this, p) }
    const use = P.useProgram
    P.useProgram = function (p: WebGLProgram) { now = names.get(p) ?? '-'; return use.call(this, p) }
    const px = new Uint8Array(4)
    for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'blitFramebuffer', 'texImage2D', 'compileShader', 'linkProgram']) {
      const real = P[f]
      P[f] = function (...a: any[]) {
        const t = performance.now()
        const r = real.apply(this, a)
        if (/draw|blit/.test(f)) {
          // Waited for with a read of the bound target, if it can be read.
          this.finish()
          const was = this.getParameter(this.READ_FRAMEBUFFER_BINDING)
          this.getError()
          if (!was || this.checkFramebufferStatus(this.READ_FRAMEBUFFER) === this.FRAMEBUFFER_COMPLETE) { this.readPixels(0, 0, 1, 1, this.RGBA, this.UNSIGNED_BYTE, px); this.getError() }
        }
        const ms = performance.now() - t
        if (ms > 12) w.__calls.push([Math.round(t), f, now, Math.round(ms)])
        return r
      }
    }
  })
  await page.goto(`/src/dev/m1-stage/index.html?play=${process.env.PLAY || 'plate'}&loop=0&bare=1&m1worker=0&m1soft=1`)
  await page.evaluate(() => window.m1Stage.ready)
  await page.waitForTimeout(6000)
  for (const c of await page.evaluate(() => (window as any).__calls)) console.log(c.join(' '))
})
