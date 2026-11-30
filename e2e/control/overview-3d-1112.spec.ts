/**
 * Overview, the 3D twin (Jack's 9-11 Nov lists, KAN-1934, KAN-2093, KAN-2030,
 * KAN-1834, KAN-2036, KAN-2097, KAN-2099, KAN-2118), as a person uses it:
 * - hover lights a part on the very next frame, and lets go cleanly;
 * - a click on empty stage, or on another part, lets the selected one go;
 * - the plate shows its up-and-down handle every time it is selected;
 * - each part's panel has a live line (the head's X and Y, the plate's Z);
 * - the filament's panel offers Change (through the Filament box's own plan),
 *   Load and Unload;
 * - with the printer's screen open, the model's knob turns and presses, and
 *   the framed screen gets each as its own knob (a stub /panel/ plays it).
 *
 * Nothing here moves the printer: usePrinter answers every script and each
 * test checks what was sent.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

const GPU = process.platform === 'win32' && !process.env.E2E_NO_GPU
test.use({ launchOptions: { args: GPU ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : [] } })
test.beforeEach(async ({ page }) => {
  if (!GPU) await page.addInitScript(() => localStorage.setItem('m1model', 'simple'))
})
test.slow(!GPU, 'software WebGL')

const M1_MACROS = {
  'gcode_macro LOAD_FILAMENT': {},
  'gcode_macro UNLOAD_FILAMENT': {},
  configfile: {
    settings: {
      'gcode_macro load_filament': { gcode: 'FILAMENT_INSERT_FLOW {rawparams}' },
      'gcode_macro unload_filament': { gcode: 'M104 S250\nG1 E-30 F3600' }
    }
  }
}

async function partsReady (page: Page): Promise<{ parts: Locator, stage: Locator }> {
  const stage = page.getByTestId('m1-live')
  await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
  const parts = page.getByTestId('m1-parts')
  await expect(parts).toBeAttached()
  return { parts, stage }
}

async function needAccurate (stage: Locator) {
  await expect(stage).toHaveAttribute('data-model', /accurate|simple/, { timeout: 60_000 })
  test.skip(await stage.getAttribute('data-model') !== 'accurate', 'the accurate model draws only with the GPU')
}

async function canvasBox (page: Page) {
  return (await page.locator('.m1-live__canvas').boundingBox())!
}

/**
 * A point on the stage over `part`: where its hairline starts (its middle) when its chip
 * selects it, then let go again. Checked by pointing there until it lights.
 */
async function findPart (page: Page, parts: Locator, part: string): Promise<{ x: number, y: number }> {
  await page.getByTestId(`m1-part-${part}`).focus()
  await expect(parts).toHaveAttribute('data-selected', part)
  await page.waitForTimeout(1200)
  const dot = page.locator('.m1-parts__leader circle')
  await expect(dot).toBeAttached()
  const at = await parts.evaluate(el => {
    const c = el.querySelector('.m1-parts__leader circle')!
    const r = el.getBoundingClientRect()
    return { x: r.left + Number(c.getAttribute('cx')), y: r.top + Number(c.getAttribute('cy')) }
  })
  await page.keyboard.press('Escape')
  await page.locator('body').focus().catch(() => {})
  await expect(parts).toHaveAttribute('data-selected', '')
  await page.waitForTimeout(1200)
  await page.mouse.move(at.x, at.y)
  await expect(parts).toHaveAttribute('data-hovered', part)
  return at
}

/** An empty corner of the stage: nothing of the printer there. */
async function emptyPoint (page: Page) {
  const box = await canvasBox(page)
  return { x: box.x + 12, y: box.y + box.height - 12 }
}

/**
 * Sends one pointer move to the stage's canvas and counts the animation
 * frames until `data-hovered` reads `want`. -1 if not within `limit` frames.
 */
async function framesUntilHover (page: Page, at: { x: number, y: number }, want: string, limit = 30): Promise<number> {
  return await page.evaluate(async ({ at, want, limit }) => {
    const canvas = document.querySelector('.m1-live__canvas') as HTMLCanvasElement
    const parts = document.querySelector('[data-tid="m1-parts"]') as HTMLElement
    canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: at.x, clientY: at.y, pointerType: 'mouse', bubbles: true, isPrimary: true }))
    for (let frames = 0; frames <= limit; frames++) {
      if ((parts.getAttribute('data-hovered') ?? '') === want) return frames
      await new Promise(resolve => requestAnimationFrame(resolve))
    }
    return -1
  }, { at, want, limit })
}

test.describe('desktop pointer', () => {
  test.skip(({ isMobile }) => isMobile, 'a finger has no hover; the phone has the chips')

  test('hover lights a part on the next frame, and lets go of it cleanly', async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed())
    await open('/')
    const { parts, stage } = await partsReady(page)
    await needAccurate(stage)
    const on = await findPart(page, parts, 'plate')
    const off = await emptyPoint(page)
    await page.mouse.move(off.x, off.y)
    await expect(parts).toHaveAttribute('data-hovered', '')
    // Five times on and off: each time the glow is there within two frames (the pick runs on the next frame) …
    for (let i = 0; i < 5; i++) {
      const lit = await framesUntilHover(page, on, 'plate')
      expect(lit, `hover ${i + 1}`).toBeGreaterThanOrEqual(0)
      expect(lit, `hover ${i + 1}`).toBeLessThanOrEqual(2)
      // … and off the part it goes, without a flicker back, within a fifth of a second (12 frames at 60 Hz).
      const out = await framesUntilHover(page, off, '')
      expect(out, `leave ${i + 1}`).toBeGreaterThanOrEqual(0)
      expect(out, `leave ${i + 1}`).toBeLessThanOrEqual(14)
    }
    expect(printer.gcode).toEqual([])
  })

  test('a click on empty stage lets the part go; a click on another part switches to it', async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed())
    await open('/')
    const { parts, stage } = await partsReady(page)
    await needAccurate(stage)
    const head = await findPart(page, parts, 'toolhead')
    const plate = await findPart(page, parts, 'plate')
    await page.mouse.click(plate.x, plate.y)
    await expect(parts).toHaveAttribute('data-selected', 'plate')
    const off = await emptyPoint(page)
    await page.mouse.click(off.x, off.y)
    await expect(parts).toHaveAttribute('data-selected', '')
    await expect(page.getByTestId('m1-parts-label')).toHaveCount(0)

    await page.mouse.click(plate.x, plate.y)
    await expect(parts).toHaveAttribute('data-selected', 'plate')
    // Straight onto another part (the head): the plate goes and the head is selected.
    await page.mouse.click(head.x, head.y)
    await expect(parts).toHaveAttribute('data-selected', 'toolhead')
    await expect(page.getByTestId('m1-parts-label')).toHaveAttribute('data-part', 'toolhead')
    await expect(page.getByTestId('m1-plate-handle')).toHaveCount(0)
    expect(printer.gcode).toEqual([])
  })

  test('the plate shows its handle every time it is selected', async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed({ position: [100, 100, 10] }))
    await open('/')
    const { parts, stage } = await partsReady(page)
    await needAccurate(stage)
    const plate = await findPart(page, parts, 'plate')
    const off = await emptyPoint(page)
    for (let i = 0; i < 4; i++) {
      await page.mouse.click(plate.x, plate.y)
      await expect(parts).toHaveAttribute('data-selected', 'plate')
      const handle = page.getByTestId('m1-plate-handle')
      await expect(handle, `selection ${i + 1}`).toBeVisible()
      await expect(handle).toHaveAttribute('data-movable', 'on')
      // Pointing at the plate says it goes up and down.
      await page.mouse.move(plate.x + 1, plate.y)
      await expect.poll(() => page.locator('.m1-live__canvas').evaluate(c => (c as HTMLElement).style.cursor)).toBe('ns-resize')
      await page.mouse.click(off.x, off.y)
      await expect(handle).toHaveCount(0)
    }
    expect(printer.gcode).toEqual([])
  })

  test('the filament panel offers Change, Load and Unload; Change on an idle printer opens the material panel and sends nothing', async ({ page, open }) => {
    const printer = await usePrinter(page, { ...PRESETS.idleHomed(), ...M1_MACROS })
    await open('/')
    const { parts, stage } = await partsReady(page)
    await needAccurate(stage)
    // Picked by its chip (hovering the spool to pick it is overview-3d-scene-1111's).
    await page.getByTestId('m1-part-filament').focus()
    await expect(parts).toHaveAttribute('data-selected', 'filament')
    const options = page.getByTestId('m1-options-filament')
    await expect(options).toBeVisible()
    await expect(options.getByTestId('m1-change')).toBeEnabled()
    await expect(options.getByTestId('m1-load')).toBeVisible()
    await expect(options.getByTestId('m1-unload')).toBeVisible()
    await options.getByTestId('m1-change').click()
    await expect(page.getByTestId('m1-material')).toHaveAttribute('aria-expanded', 'true')
    expect(printer.gcode).toEqual([])
  })
})

test('each part says where it is, live: the head its X and Y, the plate its Z', async ({ page, open }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed({ position: [100, 100, 10] }))
  await open('/')
  await partsReady(page)
  const head = page.getByTestId('m1-part-toolhead')
  await head.focus()
  const label = page.getByTestId('m1-parts-label')
  await expect(label).toContainText('X 100 Y 100')
  printer.report({
    toolhead: { position: [42, 120, 10, 0] },
    gcode_move: { position: [42, 120, 10, 0], gcode_position: [42, 120, 10, 0] },
    motion_report: { live_position: [42, 120, 10, 0] }
  })
  await expect(label).toContainText('X 42 Y 120')
  await page.keyboard.press('ArrowLeft')
  await expect(label).toHaveAttribute('data-part', 'plate')
  await expect(label).toContainText('Z 10.0')
  expect(printer.gcode).toEqual([])
})

// A stub /panel/: the real handshake, then it shows each knob message it gets.
const STUB_KNOB = `<!doctype html><html><body style="background:#111;color:#fff"><script>
  const seen = []
  window.addEventListener('message', e => {
    if (e.source !== window.parent || !e.data || e.data.type !== 'muon-panel-port') return
    e.ports[0].onmessage = m => {
      if (m.data && m.data.kind === 'input') { seen.push(m.data); window.parent.postMessage({ type: 'stub-knob', seen }, '*') }
    }
  })
  window.parent.postMessage({ type: 'muon-panel-hello', version: 1 }, '*')
</script></body></html>`

type Knob = { kind: 'input', input: 'turn' | 'press', detents?: number }

test('with the screen open, the model knob turns and presses, and the screen gets each as its knob', async ({ page, open, isMobile }) => {
  await page.addInitScript(() => {
    window.addEventListener('message', e => {
      if (e.data?.type === 'stub-knob') (window as unknown as { stubKnob: unknown }).stubKnob = e.data.seen
    })
  })
  await page.route('**/panel/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: STUB_KNOB }))
  const printer = await usePrinter(page, PRESETS.idleHomed())
  await open('/')
  const { stage } = await partsReady(page)
  await needAccurate(stage)
  if (isMobile) await page.getByTestId('m1-part-screen').tap()
  else {
    await page.getByTestId('m1-part-screen').focus()
    await page.getByTestId('m1-part-screen').press('Enter')
  }
  await expect(page.getByTestId('m1-screen')).toHaveAttribute('data-phase', 'open')
  await expect(page.getByTestId('m1-parts')).toHaveAttribute('data-view', 'screen')
  // Top-down onto the screen.
  await expect.poll(async () => Number(await stage.getAttribute('data-camera-phi'))).toBeLessThan(0.05)
  const knob = async () => await page.evaluate(() => (window as unknown as { stubKnob?: Knob[] }).stubKnob ?? [])
  const presses0 = Number(await stage.getAttribute('data-knob-presses'))
  const box = await canvasBox(page)
  const [rx, ry] = ((await stage.getAttribute('data-knob-rim')) ?? '').split(',').map(Number)
  if (isMobile) await page.touchscreen.tap(box.x + rx, box.y + ry)
  else await page.mouse.click(box.x + rx, box.y + ry)
  await expect(stage).toHaveAttribute('data-knob-presses', String(presses0 + 1))
  await expect.poll(knob).toEqual([{ kind: 'input', input: 'press' }])
  if (!isMobile) {
    await page.mouse.move(box.x + 60, box.y + box.height * 0.5)
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 100)
    await expect.poll(async () => (await knob()).filter(k => k.input === 'turn').reduce((n, k) => n + (k.detents ?? 0), 0)).toBe(3)
  }
  expect(printer.gcode).toEqual([])
})
