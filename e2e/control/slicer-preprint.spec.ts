import { createHash } from 'node:crypto'
import type { Locator } from '@playwright/test'
import { test, expect } from '../fixtures'
import { PRESETS, usePrinter } from './printer'

test.use({ serviceWorkers: 'block' })

// Only the embedded slicer is fake. Fluidd requires the requesting frame to have
// uploaded the file in this session before it will open its confirmation dialog.
const gcode = 'G28\n'
const checksum = createHash('sha256').update(gcode).digest('hex')
const embed = `<!doctype html>
<meta name="muon3d-embed-hosts" content="'self'">
<button disabled data-mode="start">Print now</button>
<button disabled data-mode="queue">Add to the queue</button>
<output></output>
<script>
  const nonce = crypto.randomUUID().replaceAll('-', '')
  const hello = setInterval(() => parent.postMessage({
    protocol: 'printer-bridge', type: 'hello', versions: [1], nonce,
    app: 'e2e-slicer', appVersion: '0.6.0', features: []
  }, location.origin), 50)
  window.onmessage = ({ data, ports }) => {
    if (data?.type !== 'welcome' || data.nonce !== nonce) return
    clearInterval(hello)
    const port = ports[0]
    const send = (id, op, params) => port.postMessage({ v: 1, id, op, params })
    port.onmessage = ({ data: { re, printer, result, error } }) => {
      if (error) document.querySelector('output').textContent = JSON.stringify(error)
      if (!result) return
      if (re === 1) {
        const bytes = new TextEncoder().encode(${JSON.stringify(gcode)}).buffer
        send(2, 'files.upload', { printer, name: 'cube.gcode', size: bytes.byteLength, checksum: '${checksum}', bytes })
      }
      if (re === 2) {
        document.querySelectorAll('button').forEach(button => {
          button.disabled = false
          button.onclick = () => send(3, 'print.request', {
            printer, paths: [result.path], mode: button.dataset.mode, plateClear: 'ask'
          })
        })
      }
    }
    send(1, 'printer.get', { printer: null })
  }
</script>`

async function expectFullHint (hint: Locator, text: string) {
  await expect(hint).toBeVisible()
  await expect(hint).toHaveText(text)
  await expect(hint).toBeInViewport({ ratio: 1 })
  // Intersection alone misses text clipped inside the hint itself.
  await expect.poll(() => hint.evaluate(el =>
    el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight
  )).toBe(true)
}

test.beforeEach(async ({ page, open }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.route('**/slicer/embed.html*', route => route.fulfill({ contentType: 'text/html', body: embed }))
  await page.route('**/server/files/upload', route => route.fulfill({
    status: 201, json: { item: { path: 'cube.gcode', root: 'gcodes', size: gcode.length }, print_started: false }
  }))
  await open('/slice')
})

test('Slice explains why Print now is disabled until all three checks are ticked', async ({ page }) => {
  await page.frameLocator('iframe[title="Muon3D Slicer"]').getByRole('button', { name: 'Print now' }).click()
  const dialog = page.getByTestId('slicer-confirm')
  const print = dialog.getByRole('button', { name: 'Print now' })
  const hint = dialog.getByTestId('preprint-hint')
  const instruction = 'Print now turns on when all three are ticked.'
  await expectFullHint(hint, instruction)
  await expect(print).toBeDisabled()
  await expect(print).toHaveAccessibleDescription(instruction)

  for (const key of ['plate', 'material', 'clean']) {
    await dialog.getByTestId(`preprint-${key}`).click()
  }
  await expectFullHint(hint, 'All three are ticked. You are good to go.')
  await expect(print).toBeEnabled()
  await expect(print).not.toHaveAttribute('aria-describedby')
  await expect(print).toHaveAccessibleDescription('')

  // Once armed, only the checklist can explain the disabled state.
  await dialog.getByTestId('preprint-clean').click()
  await expect(print).toBeDisabled()
  await expect(print).toHaveAccessibleDescription(instruction)
})

for (const [width, height] of [[360, 640], [780, 360]]) {
  test(`the print check scrolls inside itself at ${width}x${height}: title, buttons and STOP stay in view`, async ({ page }, info) => {
    await page.setViewportSize({ width, height })
    await page.frameLocator('iframe[title="Muon3D Slicer"]').getByRole('button', { name: 'Print now' }).click()
    const dialog = page.getByTestId('slicer-confirm')
    const print = dialog.getByRole('button', { name: 'Print now' })
    for (const shown of [print, dialog.locator('[data-test="slicer-confirm-upload"]'), dialog.getByTestId('preprint-hint')]) {
      await expect(shown).toBeInViewport({ ratio: 1 })
    }
    await expect(dialog.getByRole('heading').first()).toBeInViewport({ ratio: 1 })
    // The last check is reached by scrolling inside the dialog.
    await dialog.getByTestId('preprint-clean').click()
    await expect(dialog.getByTestId('preprint-clean')).toBeInViewport()
    await expect(print).toBeInViewport({ ratio: 1 })
    expect(await page.locator('[data-tid="header-stop"]').evaluate(el => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    })).toBe(true)
    await page.screenshot({ path: info.outputPath(`print-check-${width}x${height}.png`) })
  })
}

test('Slice omits the checklist hint when adding to the queue', async ({ page }) => {
  await page.frameLocator('iframe[title="Muon3D Slicer"]').getByRole('button', { name: 'Add to the queue' }).click()
  const dialog = page.getByTestId('slicer-confirm')
  const queue = dialog.getByRole('button', { name: 'Add to the queue' })
  await expect(queue).toBeEnabled()
  await expect(queue).not.toHaveAttribute('aria-describedby')
  await expect(dialog.getByTestId('preprint-hint')).toHaveCount(0)
})
