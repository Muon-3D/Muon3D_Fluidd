import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { OPEN_PRINTER, setPairingGate, useNearbyPrinters } from '../fakes/blePair'
import { overlay, PRESETS, usePrinter } from './printer'
import { usePartsReads } from './parts-read'

function status (state = 'standby', print: string[] = []) {
  return overlay(PRESETS.idleHomed(), {
    print_stats: { state },
    pause_resume: { is_paused: state === 'paused' },
    m1_machine: {
      activity: state === 'standby' ? 'idle' : state,
      missing: { print, home_xy: [], home_z: print.filter(key => key === 'plate_absent') },
      ready: { print: !print.length },
      gate: null
    },
    configfile: {
      settings: {
        'gcode_macro wind_down': { gcode: 'G28\nCOOL_DOWN' },
        'gcode_macro cool_down': { gcode: 'M104 S0' },
        'gcode_macro explain': { gcode: 'RESPOND MSG="G28 M107 BED_MESH_CALIBRATE"\n; G1 Z5' },
        'gcode_macro cancel_and_close': { gcode: 'EXPLAIN\nCANCEL_PRINT' },
        'gcode_macro _cancel_calibrate_probe': { gcode: '_STOW_IF_IDLE' },
        'gcode_macro _stow_if_idle': { gcode: 'G0 Z140' },
        'gcode_macro _do_unload_m600': { gcode: 'G0 Z140' },
        'gcode_macro filament_load': { gcode: 'G0 Z140' },
        'gcode_macro m701': { gcode: 'FILAMENT_LOAD' }
      }
    }
  })
}

async function send (page: Page, script: string) {
  await page.getByTestId('console-input').fill(script)
  await page.getByTestId('console-output').getByRole('button', { name: 'Send', exact: true }).click()
}

const alert = (page: Page) => page.getByTestId('console-output').getByRole('alert')
const dialog = (page: Page) => page.getByTestId('setup-parts')
const frames = (page: Page) => page.evaluate(() => new Promise<number>(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))))

for (const width of [390, 1280]) {
  test.describe('Parts and commands at ' + width, () => {
    test.use({ viewport: { width, height: 844 }, serviceWorkers: 'block' })

    test('M1 sends urgent lines in order and the nested macro whole during a print', async ({ page, open }) => {
      const printer = await usePrinter(page, status('printing', ['plate_absent']), { ticks: false })
      await open('/console')
      await send(page, 'G28 X Y\nPAUSE\nG1 Z10\nCANCEL_PRINT\nTURN_OFF_HEATERS\nM107\nWIND_DOWN')
      await expect(alert(page)).toContainText('The rest was not sent.')
      await expect(alert(page)).toContainText(/print is running/i)
      await expect.poll(() => printer.gcode).toEqual(['PAUSE', 'CANCEL_PRINT', 'TURN_OFF_HEATERS', 'M107', 'WIND_DOWN'])
      await expect(dialog(page)).toBeHidden()
    })

    test('M4 ignores prompt text and sends both homing and probe cancellations', async ({ page, open }) => {
      const printer = await usePrinter(page, status('standby', ['plate_absent']), { ticks: false })
      await open('/console')
      await send(page, 'EXPLAIN')
      await expect.poll(() => printer.gcode).toEqual(['EXPLAIN'])
      for (const [index, command] of ['CANCEL_AND_CLOSE', '_CANCEL_CALIBRATE_PROBE', 'CANCEL_AND_CLOSE'].entries()) {
        if (index === 1) printer.report(overlay(status('standby', ['plate_absent']), { idle_timeout: { state: 'Printing' } }))
        if (index === 2) printer.report(overlay(status('printing', ['plate_absent']), { m1_machine: { activity: 'preparing' } }))
        printer.say('// action:prompt_begin Continue?', '// action:prompt_footer_button Cancel|' + command + '|error', '// action:prompt_show')
        await page.getByTestId('printer-prompt-button-0').click()
        await expect.poll(() => printer.gcode.length).toBe(index + 2)
        await expect(dialog(page)).toBeHidden()
        printer.say('// action:prompt_end')
        await expect(page.getByTestId('printer-prompt-button-0')).toBeHidden()
      }
      expect(printer.gcode).toEqual(['EXPLAIN', 'CANCEL_AND_CLOSE', '_CANCEL_CALIBRATE_PROBE', 'CANCEL_AND_CLOSE'])
    })

    test('M5 a paused print allows its own unload and filament aliases but refuses Home', async ({ page, open }) => {
      const printer = await usePrinter(page, status('paused', ['plate_absent']), { ticks: false })
      await open('/console')
      printer.say('// action:prompt_begin Change filament', '// action:prompt_button Unload|_DO_UNLOAD_M600', '// action:prompt_show')
      await page.getByTestId('printer-prompt-item-0').click()
      await expect.poll(() => printer.gcode).toEqual(['_DO_UNLOAD_M600'])
      printer.say('// action:prompt_end')
      await expect(page.getByTestId('printer-prompt-item-0')).toBeHidden()
      await send(page, 'M701')
      await expect.poll(() => printer.gcode).toEqual(['_DO_UNLOAD_M600', 'M701'])
      await send(page, 'G28')
      await expect(alert(page)).toContainText(/paused/)
      await expect(dialog(page)).toBeHidden()
      expect(printer.gcode).toEqual(['_DO_UNLOAD_M600', 'M701'])
    })

    test('M6 the printer waits for filament, detection and power, only the plate needs a new press', async ({ page, open }) => {
      const waits = ['filament_absent', 'hotend_detecting', 'bed_power_starting']
      const printer = await usePrinter(page, status('standby', waits), { ticks: false })
      const reads = await usePartsReads(page, printer)
      await open('/console')
      const start = 'SDCARD_PRINT_FILE FILENAME=sample.gcode'
      await send(page, start)
      await expect.poll(() => printer.gcode).toEqual([start])
      await expect(page.getByTestId('console-input')).toHaveValue('')
      await expect(dialog(page)).toBeHidden()
      printer.report(status('standby', [...waits, 'plate_absent']))
      await frames(page)
      await send(page, start)
      await expect(page.getByTestId('setup-parts-title')).toHaveText('Put the plate on')
      printer.report(status('standby', waits))
      await expect(page.getByTestId('parts-go')).toHaveText('Start print')
      expect(printer.gcode).toEqual([start])
      const before = reads.count
      await page.getByTestId('parts-go').click()
      await expect.poll(() => printer.gcode).toEqual([start, start])
      expect(reads.count).toBe(before + 1)
      await expect(dialog(page)).toBeHidden()
    })

    for (const m1_machine of [null, { activity: 'idle', missing: { print: [] } }]) {
      test('M3 Home keeps the live path with ' + (m1_machine ? 'only the print field' : 'no machine object'), async ({ page, open }) => {
        const printer = await usePrinter(page, { ...PRESETS.idleHomed(), m1_machine }, { ticks: false })
        const reads = await usePartsReads(page, printer)
        await open('/control')
        const before = reads.count
        await page.getByTestId('home-all').click()
        await expect.poll(() => printer.gcode).toEqual(['G28'])
        expect(reads.count).toBe(before)
        await expect(dialog(page)).toBeHidden()
      })
    }

    test('M7 a held Enter cannot retry a refused move when the printer becomes idle', async ({ page, open }) => {
      const printer = await usePrinter(page, status('printing'), { ticks: false })
      const reads = await usePartsReads(page, printer)
      await open('/console')
      await page.getByTestId('console-input').fill('G28')
      const before = reads.count
      await page.keyboard.down('Control')
      await page.keyboard.down('Enter')
      await expect(alert(page)).toContainText(/print is running/i)
      printer.report(status())
      await frames(page)
      await page.keyboard.down('Enter')
      await expect(alert(page)).toContainText('Press again.')
      await page.keyboard.up('Enter')
      expect(printer.gcode).toEqual([])
      expect(reads.count).toBe(before)
      await page.keyboard.press('Enter')
      await page.keyboard.up('Control')
      await expect.poll(() => printer.gcode).toEqual(['G28'])
      expect(reads.count).toBe(before + 1)
    })

    test('M7 probe the question and a failed final read without moving', async ({ page, open }, info) => {
      const printer = await usePrinter(page, status('standby', ['plate_absent']), { ticks: false })
      const reads = await usePartsReads(page, printer)
      await open('/console')
      const submit = page.getByTestId('console-output').getByRole('button', { name: 'Send', exact: true })
      await page.getByTestId('console-input').fill('FORCE_MOVE STEPPER=stepper_z DISTANCE=1 VELOCITY=2')
      await submit.evaluate(el => el.addEventListener('pointerdown', () => performance.mark('parts-press'), { once: true }))
      await submit.click()
      await expect(page.getByTestId('parts-question')).toHaveText("Control can't tell whether this moves the printer.")
      const end = await frames(page)
      const start = await page.evaluate(() => performance.getEntriesByName('parts-press')[0].startTime)
      info.annotations.push({ type: 'press to two frames after visible question (ms)', description: (end - start).toFixed(1) })
      reads.fail = true
      printer.report(status())
      await page.getByTestId('parts-go').click()
      await expect(alert(page)).toContainText("couldn't check the fitted parts")
      await frames(page)
      expect(printer.gcode).toEqual([])
    })

    test.describe('while rights are being checked', () => {
      test.use({ signedIn: false })
      test('M2 urgent printer prompt items and footer are usable while Home is locked', async ({ page }) => {
        await useNearbyPrinters(page, OPEN_PRINTER, { advertise: true, ownerOnly: 'after-160' })
        const printer = await usePrinter(page, status(), { ticks: false })
        printer.state.answers['server.muon.identity'] = {
          endpoint_id: OPEN_PRINTER.id, name: OPEN_PRINTER.advertised, display: OPEN_PRINTER.advertised
        }
        await page.goto('/')
        await ready(page)
        await page.evaluate(() => { (window as any).__e2ePair.level = 'starting' })
        await page.getByRole('button', { name: 'Look nearby' }).click()
        await setPairingGate(page, true)
        await page.getByRole('button', { name: 'Pair over Bluetooth', exact: true }).click()
        await expect(page).toHaveURL(url => url.pathname.includes(OPEN_PRINTER.advertised.replace(/^muon-/, '')))
        await expect.poll(() => page.evaluate(async id => {
          const path = '/src/services/muon-ble/link.ts'
          const { remoteRouteLabel } = await import(/* @vite-ignore */ path)
          return remoteRouteLabel(id)
        }, OPEN_PRINTER.id)).toBe('Via Bluetooth')
        await page.evaluate(async () => {
          const path = '/src/router/index.ts'
          const { default: router } = await import(/* @vite-ignore */ path)
          await router.push('/' + location.pathname.split('/')[1] + '/control')
        })
        await expect(page.getByText('Checking what you can do here…').first()).toBeVisible()
        await expect.poll(() => printer.socketOpens).toBeGreaterThan(0)
        printer.say('// action:prompt_begin Choose an action', '// action:prompt_button Pause|PAUSE',
          '// action:prompt_button Heat off|M104 S0', '// action:prompt_button Fan off|M107',
          '// action:prompt_button Home|G28', '// action:prompt_footer_button Cancel|CANCEL_PRINT|error', '// action:prompt_show')
        await expect(page.getByTestId('printer-prompt-locked')).toContainText('Checking')
        await expect(page.getByTestId('printer-prompt-item-3')).toBeDisabled()
        for (const id of ['item-0', 'item-1', 'item-2', 'button-0']) {
          const button = page.getByTestId('printer-prompt-' + id)
          await expect(button).toBeEnabled()
          await button.click()
        }
        await expect.poll(() => printer.gcode).toEqual(['PAUSE', 'M104 S0', 'M107', 'CANCEL_PRINT'])
      })
    })
  })
}
