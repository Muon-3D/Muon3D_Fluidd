/**
 * KAN-2606: the motion controls only reflect what Klipper does. Klipper is the
 * safety guard; Control shows the printer's state and never adds a limit.
 *
 * - (a) a jog pressed while the last move is still in flight is held (one
 *   place, the latest press wins, a few seconds at most) and sent once when the
 *   printer is ready; the keys show they are busy; the view stays on the
 *   toolhead; a press that waits too long says so, it is never lost quietly;
 * - (b) mid-print there are no move controls on any surface, just a plain line;
 * - (c) when Klipper refuses a move, its own words show next to the control.
 *
 * Every script is answered by usePrinter, so nothing reaches the shared mock.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS, type PrinterHandle } from './printer'

const PRINTING = {
  print_stats: { state: 'printing', filename: 'benchy.gcode' },
  virtual_sdcard: { is_active: true, progress: 0.2 },
  idle_timeout: { state: 'Printing' }
}

/** The printer reports the head at `at` (the last move has landed). */
const landed = (printer: PrinterHandle, at: [number, number, number]) => printer.report(PRESETS.idleHomed({ position: at }))

test.describe('(a) a jog during a move in flight is held, then sent once', () => {
  test('the second and third presses replace each other, the keys say busy, and only the latest goes when the printer is ready', async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed({ position: [100, 100, 10] }))
    await open('/control')
    const move = page.getByTestId('control-move')
    const right = move.getByTestId('jog-e')
    const left = move.getByTestId('jog-w')

    // The first jog is sent, and its answer is held: the move has not returned.
    const release = printer.hold(/G1/)
    await right.click()
    await expect.poll(() => printer.gcode.length).toBe(1)
    await expect(right).toHaveAttribute('aria-busy', 'true')
    await expect(right).toBeEnabled()

    // Two more presses too early: neither is sent, and the later one replaces the earlier.
    await right.click()
    await left.click()
    await expect(move.getByTestId('move-held')).toBeVisible()
    await page.waitForTimeout(400)
    expect(printer.gcode).toHaveLength(1)

    // The move returns and the head is reported where it was sent: the held press goes, once.
    release()
    landed(printer, [110, 100, 10])
    await expect.poll(() => printer.gcode.length).toBe(2)
    expect(printer.gcode[1]).toContain('G1 X-10')
    await page.waitForTimeout(800)
    expect(printer.gcode).toHaveLength(2)
    await expect(move.getByTestId('move-held')).toHaveCount(0)

    // Still on the toolhead's page, with its pad.
    await expect(page).toHaveURL(/\/control/)
    await expect(move.getByTestId('move-pad')).toBeVisible()
  })

  test('Home pressed during a move waits for it, and goes once', async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed({ position: [100, 100, 10] }))
    await open('/control')
    const move = page.getByTestId('control-move')
    const release = printer.hold(/G1/)
    await move.getByTestId('jog-e').click()
    await expect.poll(() => printer.gcode.length).toBe(1)
    await expect(move.getByTestId('home-all')).toHaveAttribute('aria-busy', 'true')
    await move.getByTestId('home-all').click()
    await page.waitForTimeout(400)
    expect(printer.gcode).toHaveLength(1)
    release()
    landed(printer, [110, 100, 10])
    await expect.poll(() => printer.gcode).toEqual([printer.gcode[0], 'G28'])
    await expect(page).toHaveURL(/\/control/)
  })

  test('a press that waits too long is dropped out loud, never quietly', async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed({ position: [100, 100, 10] }))
    await open('/control')
    const move = page.getByTestId('control-move')
    const release = printer.hold(/G1/)
    await move.getByTestId('jog-e').click()
    await expect.poll(() => printer.gcode.length).toBe(1)
    await move.getByTestId('jog-w').click()
    await expect(move.getByTestId('move-held')).toBeVisible()
    await expect(move.getByTestId('move-notice')).toContainText(/waited too long/i, { timeout: 12_000 })
    await expect(move.getByTestId('move-held')).toHaveCount(0)
    expect(printer.gcode).toHaveLength(1)
    release()
  })
})

test.describe('(a) the Overview toolhead view stays put', () => {
  test.use({ webgl: true })
  test.skip(({ isMobile }) => isMobile, 'the 3D stage is the desktop path')
  test.skip(process.platform !== 'win32' || !!process.env.E2E_NO_GPU, 'the 3D stage needs the GPU')

  test('a jog in flight and a held second one keep the camera on the toolhead and its options', async ({ page, open }) => {
    // The top view needs the accurate model, also where this browser draws in software.
    await page.addInitScript(() => localStorage.setItem('m1model', 'accurate'))
    const printer = await usePrinter(page, PRESETS.idleHomed({ position: [100, 100, 10] }))
    await open('/')
    await expect(page.getByTestId('m1-live')).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
    await page.getByTestId('m1-part-toolhead').focus()
    await expect(page.getByTestId('m1-parts')).toHaveAttribute('data-view', 'top')
    await expect(page.getByTestId('m1-options-toolhead')).toBeVisible()
    const release = printer.hold(/G1/)
    await page.getByTestId('m1-pad-e').click()
    await expect.poll(() => printer.gcode.length).toBe(1)
    await page.getByTestId('m1-pad-e').click()
    // The second press is held, not sent. Let the first land at once: a held press is dropped after a few seconds, and the 3D stage is slow to draw.
    const sentWhileHeld = printer.gcode.length
    release()
    landed(printer, [110, 100, 10])
    expect(sentWhileHeld).toBe(1)
    // The held press itself is pinned on the Jog tile below (exactly two sends): the 3D stage draws too slowly on a loaded machine to time it here.
    await expect(page.getByTestId('m1-parts')).toHaveAttribute('data-view', 'top')
    await expect(page.getByTestId('m1-options-toolhead')).toBeVisible()
  })
})

test.describe('(a) the Overview Jog tile holds a too-early press exactly once', () => {
  test('a second press during a move is sent once when it lands: two sends in all, never three, and no notice', async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed({ position: [100, 100, 10] }))
    await open('/')
    const jog = page.locator('[data-tile="jog"]')
    await jog.scrollIntoViewIfNeeded()
    const release = printer.hold(/G1/)
    await jog.getByTestId('jog-e').click()
    await expect.poll(() => printer.gcode.length).toBe(1)
    await jog.getByTestId('jog-e').click()
    await expect(jog.getByTestId('jog-held')).toBeVisible()
    expect(printer.gcode).toHaveLength(1)
    release()
    // The head is reported where the first jog sent it, whatever the tile's step is.
    landed(printer, [100 + Number(/G1 X(-?[\d.]+)/.exec(printer.gcode[0])?.[1]), 100, 10])
    await expect.poll(() => printer.gcode.length).toBe(2)
    await page.waitForTimeout(1000)
    expect(printer.gcode).toHaveLength(2)
    await expect(jog.getByTestId('jog-held')).toHaveCount(0)
    await expect(jog.getByTestId('jog-notice')).toHaveCount(0)
  })
})

/** A Control page with the macros the printer has, the way a real M1 declares them. */
async function mid (page: Page, open: (path: string) => Promise<void>, path: string) {
  const idle = PRESETS.idleHomed({ position: [100, 100, 10] })
  idle.configfile.settings = {
    ...idle.configfile.settings,
    'gcode_macro park_head': { gcode: 'G1 X0 Y0', description: 'Park the head' },
    'gcode_macro purge_line': { gcode: 'G1 X10', description: 'Purge a line' }
  }
  // The store lists a printer's macros from the gcode_macro objects it reports.
  idle['gcode_macro park_head'] = {}
  idle['gcode_macro purge_line'] = {}
  const printer = await usePrinter(page, idle)
  printer.state.extra = ['gcode_macro park_head', 'gcode_macro purge_line']
  await open(path)
  return printer
}

test.describe('(b) mid-print there are no move controls', () => {
  const LINE = /Moving the toolhead is off while printing/

  test('Control: Movement has no pad, trackpad, home or motors, only the line', async ({ page, open }) => {
    const printer = await mid(page, open, '/control')
    const move = page.getByTestId('control-move')
    await expect(move.getByTestId('jog-e')).toBeVisible()
    printer.report(PRINTING)
    await expect(move.getByTestId('move-printing')).toHaveText(LINE)
    for (const tid of ['move-pad', 'move-trackpad', 'home-all', 'home-z', 'move-more', 'jog-e', 'jog-z-up', 'move-goto', 'motors-off']) {
      await expect(move.getByTestId(tid)).toHaveCount(0)
    }
  })

  test('Control: quick commands and the macro grid hide plain moves', async ({ page, open }) => {
    const printer = await mid(page, open, '/control')
    await expect(page.getByTestId('macro-PARK_HEAD').or(page.getByTestId('qc-PARK_HEAD')).first()).toBeVisible()
    printer.report(PRINTING)
    await expect(page.getByTestId('macro-PARK_HEAD')).toHaveCount(0)
    await expect(page.getByTestId('qc-PARK_HEAD')).toHaveCount(0)
  })

  test('Overview: Trackpad, Jog and Position tiles, quick actions, the Macros tile', async ({ page, open }) => {
    const printer = await mid(page, open, '/')
    await expect(page.locator('[data-cell="jog"]')).toBeVisible()
    printer.report(PRINTING)

    const trackpad = page.locator('[data-tile="trackpad"]')
    await expect(trackpad.getByTestId('move-printing')).toHaveText(LINE)
    await expect(trackpad.getByTestId('move-trackpad')).toHaveCount(0)
    await expect(trackpad.getByTestId('home-all')).toHaveCount(0)

    const jog = page.locator('[data-tile="jog"]')
    await expect(jog.getByTestId('jog-printing')).toHaveText(LINE)
    await expect(jog.locator('[data-jog]')).toHaveCount(0)
    await expect(jog.getByRole('button', { name: /^Head / })).toHaveCount(0)

    const position = page.locator('[data-tile="position"]')
    if (await position.count()) {
      await expect(position.getByTestId('position-printing')).toHaveText(LINE)
      await expect(position.getByTestId('motors-off')).toHaveCount(0)
      await expect(position.locator('[data-tid^="home-"]')).toHaveCount(0)
    }

    const macros = page.locator('[data-tile="macros"]')
    if (await macros.count()) {
      await expect(macros.getByRole('button', { name: /^(Home all|Park)/ })).toHaveCount(0)
    }

    await page.getByTestId('quick-actions').first().click()
    await expect(page.getByTestId('quick-printing')).toHaveText(LINE)
    await expect(page.getByTestId('quick-home')).toHaveCount(0)
    await expect(page.getByTestId('quick-motors')).toHaveCount(0)
    await page.keyboard.press('Escape')
  })

  test('the command palette offers no Home all and no plain-move macro', async ({ page, open }) => {
    const printer = await mid(page, open, '/')
    const search = async (q: string) => {
      if (!(await page.getByTestId('command-bar').isVisible())) await page.keyboard.press('Control+k')
      await expect(page.getByTestId('command-bar')).toBeVisible()
      await page.getByTestId('command-bar').getByRole('textbox').fill(q)
    }
    await search('home')
    await expect(page.getByTestId('command-home')).toBeVisible()
    await search('park')
    await expect(page.getByTestId('command-macro-park_head')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('command-bar')).toBeHidden()
    printer.report(PRINTING)
    await search('home')
    await expect(page.getByTestId('command-bar')).toBeVisible()
    await expect(page.getByTestId('command-home')).toHaveCount(0)
    await search('purge')
    await expect(page.getByTestId('command-macro-purge_line')).toBeVisible()
    await search('park')
    await expect(page.getByTestId('command-macro-park_head')).toHaveCount(0)
    await search('pause')
    await expect(page.getByTestId('command-pause')).toBeVisible()
  })
})

test.describe('(c) Klipper refuses a move, and says why', () => {
  test('its reason shows next to the pad, in its own words, and clears on the next good move', async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed({ position: [100, 100, 10] }))
    await open('/control')
    const move = page.getByTestId('control-move')
    printer.state.refuse.push({ pattern: /G1/, message: 'Move out of range: 110.000 100.000 10.000 [0.000]' })
    await move.getByTestId('jog-e').click()
    await expect(move.getByTestId('move-notice')).toHaveText(/Move out of range: 110\.000 100\.000 10\.000/)
    await expect(page).toHaveURL(/\/control/)

    // A good move afterwards clears it.
    printer.state.refuse.length = 0
    landed(printer, [100, 100, 10])
    await expect.poll(async () => (await move.getByTestId('jog-w').getAttribute('aria-busy')) ?? 'false').toBe('false')
    await move.getByTestId('jog-w').click()
    await expect(move.getByTestId('move-notice')).toHaveCount(0)
  })

  test('Home refused ("Must home axis first") shows on the Jog tile too', async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed({ position: [100, 100, 10] }))
    await open('/')
    const jog = page.locator('[data-tile="jog"]')
    await jog.scrollIntoViewIfNeeded()
    printer.state.refuse.push({ pattern: /G1/, message: 'Must home axis first: 90.000 100.000 10.000 [0.000]' })
    await jog.getByTestId('jog-w').click()
    await expect(jog.getByTestId('jog-notice')).toHaveText(/Must home axis first/)
  })

  test('a G28 typed in the console that Klipper refuses still shows its toast, and nothing beside the controls', async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed({ position: [100, 100, 10] }))
    printer.state.refuse.push({ pattern: /^G28/, message: 'Must home axis first: 90.000 100.000 10.000 [0.000]' })
    // The toast slot is watched, so a short-lived toast is not missed.
    await page.addInitScript(() => {
      const seen: string[] = []
      ;(window as any).__toasts = seen
      new MutationObserver(() => {
        for (const el of document.querySelectorAll('[data-tid="flash-message"]')) {
          const text = (el.textContent ?? '').trim()
          if (text && seen[seen.length - 1] !== text) seen.push(text)
        }
      }).observe(document, { subtree: true, childList: true, characterData: true })
    })
    await open('/console')
    await page.getByTestId('console-input').fill('G28')
    await page.getByTestId('console-output').getByRole('button', { name: 'Send', exact: true }).click()
    await expect.poll(() => printer.gcode).toEqual(['G28'])
    await expect.poll(() => page.evaluate(() => ((window as any).__toasts as string[]).join(' | '))).toMatch(/Must home axis first/)
  })

  test('a control Home that succeeded leaves nothing behind: a later console G28 that is refused still toasts', async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed({ position: [100, 100, 10] }))
    await page.addInitScript(() => {
      const seen: string[] = []
      ;(window as any).__toasts = seen
      new MutationObserver(() => {
        for (const el of document.querySelectorAll('[data-tid="flash-message"]')) {
          const text = (el.textContent ?? '').trim()
          if (text && seen[seen.length - 1] !== text) seen.push(text)
        }
      }).observe(document, { subtree: true, childList: true, characterData: true })
    })
    await open('/control')
    await page.getByTestId('control-move').getByTestId('home-all').click()
    await expect.poll(() => printer.gcode).toEqual(['G28'])
    // Stay in the app (no reload), move to the console page, and refuse the next G28.
    await page.evaluate(() => {
      const app = document.querySelector('#app') as any
      app.__vue__.$router.push({ path: location.pathname.replace(/control$/, 'console') })
    })
    await expect(page.getByTestId('console-input')).toBeVisible()
    printer.state.refuse.push({ pattern: /^G28/, message: 'Must home axis first: 90.000 100.000 10.000 [0.000]' })
    await page.getByTestId('console-input').fill('G28')
    await page.getByTestId('console-output').getByRole('button', { name: 'Send', exact: true }).click()
    await expect.poll(() => printer.gcode).toEqual(['G28', 'G28'])
    await expect.poll(() => page.evaluate(() => ((window as any).__toasts as string[]).join(' | '))).toMatch(/Must home axis first/)
  })
})
