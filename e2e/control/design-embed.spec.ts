import { test, expect, ready, PRINTER } from '../fixtures'
import { PRESETS, usePrinter } from './printer'
import { VITE_PORT } from '../ports'
import { SLICER } from '../library/slicer-fixture'

test.use({ serviceWorkers: 'block' })

const control = `http://localhost:${VITE_PORT}`
// A stand-in for Design in the frame: it shows what Control told it and sends a part on a press.
const DESIGN = `<!doctype html><body style="background:#222;color:#fff;font:16px sans-serif">
<button id="send">Slice</button><button id="edit">Draw</button><pre id="got"></pre><script>
  const to = '${control}'
  addEventListener('message', e => { if (e.origin === to) got.textContent += JSON.stringify(e.data) + '\\n' })
  send.onclick = () => {
    const bytes = new TextEncoder().encode('PK box').buffer
    parent.postMessage({ type: 'muon3d.design.part', v: 1, part: 'abc-1', name: 'Box.3mf', bytes }, to, [bytes])
  }
  edit.onclick = () => parent.postMessage({ type: 'muon3d.design.state', v: 1, unsaved: true, part: 'abc-1' }, to)
  parent.postMessage('muon3d-design-ready', to)
</script>`

test('a part drawn in the framed Design goes to the plate, and back to be edited (KAN-14840)', async ({ page }, info) => {
  await usePrinter(page, PRESETS.idleHomed())
  await page.route('**/src/services/suite/design-link.ts*', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()).replace(/return .*VITE_CONTROL_DESIGN_TAB.*/, 'return true') })
  })
  await page.route('**/slicer/embed.html*', route => route.fulfill({ contentType: 'text/html', body: SLICER }))
  await page.route('https://design.muon3d.com/**', route => route.fulfill({
    headers: {
      'access-control-allow-origin': control,
      'access-control-expose-headers': 'Content-Security-Policy, X-Frame-Options',
      'content-security-policy': 'frame-ancestors ' + control
    },
    contentType: 'text/html',
    body: DESIGN
  }))
  let designLoads = 0
  page.on('framenavigated', frame => { if (frame.url().startsWith('https://design.muon3d.com/')) designLoads++ })
  await page.goto(`${PRINTER}/jobs`)
  await ready(page)
  const phone = info.project.name === 'phone'
  const go = async (name: 'design' | 'jobs') => {
    // Jobs is a tab of the phone's own bar; Design is under More.
    if (phone && name === 'jobs') return page.getByTestId('tab-jobs').click()
    if (phone) await page.getByTestId('tab-more').click()
    await (phone
      ? page.getByTestId(`more-${name}`)
      : page.locator('.app-rail').getByRole('link', { name: new RegExp(`^${name}`, 'i') })).click()
  }
  await go('design')
  const design = page.frameLocator('iframe[title=Design]')
  await expect(design.locator('#got')).toContainText('"muon3d.control.theme"')
  await expect(design.locator('#got')).toContainText('"muon3d.control.printer","v":1,"facts":"#')
  expect(await design.locator('#got').innerText()).not.toMatch(/https?:|\/\/|\d+\.\d+\.\d+\.\d+/)

  await design.locator('#send').click()
  await expect(page).toHaveURL(/\/slice$/)
  const slicer = page.frameLocator('iframe[title="Muon3D Slicer"]')
  await expect(slicer.locator('#received')).toHaveText('Box.3mf PK box')
  await expect(page.locator('iframe[title=Design]')).toBeHidden()
  await page.screenshot({ path: info.outputPath('slice-with-part.png') })

  // Back to the same Design page (not loaded again), told to open that design; then the part goes again.
  await page.getByTestId('edit-in-design').click()
  await expect(page).toHaveURL(/\/design$/)
  await expect(design.locator('#got')).toContainText('"muon3d.control.open","v":1,"part":"abc-1"')
  await expect(design.locator('#got')).toContainText('"muon3d.control.taken","v":1,"ok":true')
  await page.screenshot({ path: info.outputPath('design-again.png') })
  await design.locator('#send').click()
  await expect(slicer.locator('#received')).toHaveText('Box.3mf PK box|Box.3mf PK box')

  expect(designLoads).toBe(1)

  // Unsaved work in Design is asked about on the way out.
  await page.getByTestId('edit-in-design').click()
  await design.locator('#edit').click()
  await go('jobs')
  await expect(page.getByText('Leave Design?')).toBeVisible()
  await page.getByTestId('confirm-cancel').click()
  await expect(page).toHaveURL(/\/design$/)
})
