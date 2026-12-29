import { expect, test } from '../fixtures'
import { PRESETS, usePrinter } from './printer'
import { headerStop } from './stop-press'

test('KAN-14388 frame gaps and header hits during a large preview', async ({ page, open }, info) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/preview')
  await expect(page.getByTestId('preview-page')).toBeVisible()
  await expect(headerStop(page)).toBeEnabled()
  const result = await page.evaluate(async () => {
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    const button = document.querySelector('[data-tid="header-stop"]')!
    const bytes = new Uint8Array(60 * 1024 * 1024).fill(59)
    const count = 120000
    const layer = 'SET_PRINT_STATS_INFO CURRENT_LAYER=1\n' + 'G1 X1 E1 F600\n'.repeat(1000)
    const tail = new TextEncoder().encode('\n' + layer.repeat(count / 1000))
    bytes.set(tail, bytes.length - tail.length)
    const file = { filename: 'part.gcode', size: bytes.length }
    const frame = () => new Promise<number>(resolve => requestAnimationFrame(resolve))
    const intervals = []
    let misses = 0
    let last = await frame()
    await store.dispatch('gcodePreview/loadGcode', { file, gcode: bytes.buffer })
    const preview = store.state.gcodePreview
    do {
      const now = await frame()
      intervals.push(now - last)
      last = now
      const box = button.getBoundingClientRect()
      if (!button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) misses++
    } while (preview.parserWorker)
    intervals.push(await frame() - last)
    return { intervals, misses, remainingBytes: bytes.byteLength, moves: preview.moves.length, error: preview.parserError }
  })
  await info.attach('preview-frames', { body: JSON.stringify(result), contentType: 'application/json' })
  expect(result).toMatchObject({ misses: 0, remainingBytes: 0, moves: 120000, error: '' })
  await expect(page.getByTestId('preview-layer-pill')).toBeVisible()
  expect(result.intervals.length).toBeGreaterThan(1)
})
