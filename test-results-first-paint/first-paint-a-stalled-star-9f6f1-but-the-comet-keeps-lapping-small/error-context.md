# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: first-paint.spec.ts >> a stalled start stops the fill but the comet keeps lapping
- Location: e2e\first-paint\first-paint.spec.ts:59:1

# Error details

```
Error: expect(locator).toHaveAttribute(expected) failed

Locator: locator('[data-tid=first-paint]')
Expected: "done"
Timeout: 20000ms
Error: element(s) not found

Call log:
  - Expect "toHaveAttribute" locator('[data-tid=first-paint]') with timeout 20000ms
  - waiting for locator('[data-tid=first-paint]')

```

```yaml
- banner:
  - button "Switch printer": Boxwood Klipper Startup
  - button "Quick actions"
  - button "Notices, 1 unread": "1"
  - button "Emergency Stop" [disabled]: STOP
- navigation "Pages":
  - link "Overview":
    - /url: /boxwood-367a
  - link "Jobs":
    - /url: /boxwood-367a/jobs
  - link "Control":
    - /url: /boxwood-367a/control
  - button "More"
- main:
  - heading "Overview" [level=1]
  - button "Edit"
  - text: Print job
  - paragraph: Nothing is printing. Pick something to print again, or drop a file here.
  - text: calibration_cube printed yesterday
  - button "Print" [disabled]
  - text: benchy_0.16mm_PETG printed 2 days ago
  - button "Print" [disabled]
  - text: fan_duct_v3 printed 3 days ago
  - button "Print" [disabled]
  - link "All jobs":
    - /url: /boxwood-367a/jobs
  - button "More for Print job"
  - text: Filament
  - 'button "Filament: No material loaded. Set material and colour" [disabled]': No material loaded Press to set the material and colour
  - button "Change filament" [disabled]
  - button "Load" [disabled]
  - button "Unload" [disabled]
  - button "More for Filament"
  - button "Hotend controls" [disabled]: Hotend —
  - button "More for Hotend"
  - button "Bed controls" [disabled]: Bed —
  - button "More for Bed"
  - text: Position
  - button "Motors off" [disabled]
  - text: Not homed X
  - button "Home X" [disabled]
  - text: not homed Y
  - button "Home Y" [disabled]
  - text: not homed Z
  - button "Home Z" [disabled]
  - text: not homed Print mode Not available on this printer No print modes set up. Temperatures
  - radiogroup "Time shown":
    - radio "5m"
    - radio "15m" [checked]
    - radio "20m"
  - img "Temperature history. Hover or touch the graph for exact readings."
  - group "Temperature series"
  - button "More for Temperatures"
  - heading "Trackpad" [level=2]
  - button "More for Movement"
  - paragraph: Klipper is not ready
  - text: Jog
  - group "Move the head":
    - button "Head back" [disabled]
    - button "Head left" [disabled]
    - button "Head right" [disabled]
    - button "Head forward" [disabled]
  - group "Move the plate":
    - button "Plate up (Z+)" [disabled]: Plate up
    - button "Plate down (Z−)" [disabled]: Plate down
  - radiogroup "Step":
    - radio "0.1 mm" [disabled]
    - radio "1 mm" [checked] [disabled]
    - radio "10 mm" [disabled]
    - radio "100 mm" [disabled]
  - text: Klipper is not ready
  - button "More for Jog"
  - text: Lighting Not available on this printer The M1 light strips are set through its LED_MODE command, which this printer has not reported. Quick commands
  - button "Home all" [disabled]
  - button "All commands"
  - paragraph: Klipper is not ready
  - button "More for Quick commands"
  - status
- contentinfo:
  - text: Muon3D Control v1.31.0-rc.7-1a484a7 ·
  - link "Licences":
    - /url: /licences.html
```

# Test source

```ts
  1   | /**
  2   |  * First paint (KAN-5929), flag ON: opening Control shows the rim and the
  3   |  * wordmark being printed; the rim follows the printer's real start-up and
  4   |  * stops where it stops; the splash leaves when the printer is ready and the
  5   |  * wordmark is done, and the real page is there. Run by
  6   |  * playwright.first-paint.config.ts (vite started with VITE_CONTROL_FIRST_PAINT=true).
  7   |  */
  8   | import { test, expect, ready, PRINTER } from '../fixtures'
  9   | import { usePrinter, PRESETS } from '../control/printer'
  10  | import { allPixels, rimPixels, watch, watched } from './helpers'
  11  | 
  12  | const box = '[data-tid=first-paint]'
  13  | const STEP_NAMES = ['Opening Control', 'Connecting', 'Asking the printer', 'Starting Klipper', 'Loading the printer', 'Nearly there', 'Ready']
  14  | 
  15  | test.beforeEach(async ({ page }) => {
  16  |   await watch(page)
  17  | })
  18  | 
  19  | test('opening Control shows the rim and the wordmark, in the loader\'s place', async ({ page }) => {
  20  |   const printer = await usePrinter(page, PRESETS.idleHomed())
  21  |   printer.state.results['server.info'] = { klippy_state: 'startup' }
  22  |   await page.goto(PRINTER)
  23  |   await expect(page.locator(box)).toBeVisible()
  24  |   await expect(page.locator(`${box} canvas`)).toBeVisible()
  25  |   await expect(page.getByTestId('first-paint-label')).toHaveText(/\S/)
  26  |   // The loader's own bar and wordmark are not drawn under it.
  27  |   await expect(page.locator('.muon-loader__bar')).toBeHidden()
  28  |   await expect(page.locator('.muon-loader__word')).toBeHidden()
  29  |   await expect(page.locator(box)).toHaveAttribute('data-logo', /printing|done/)
  30  | })
  31  | 
  32  | test('the rim advances with the printer\'s real start-up, and the splash gives way to the real page', async ({ page }) => {
  33  |   const printer = await usePrinter(page, PRESETS.idleHomed())
  34  |   printer.state.results['server.info'] = { klippy_state: 'startup' }
  35  |   await page.goto(PRINTER)
  36  |   await expect(page.locator(box)).toHaveAttribute('data-stage', '2')
  37  |   await expect(page.getByTestId('first-paint-label')).toHaveText('Starting Klipper')
  38  |   await expect(page.locator(box)).toHaveAttribute('data-target', '0.50')
  39  |   // Klipper comes up: the next time Control asks, it is ready.
  40  |   delete printer.state.results['server.info']
  41  |   await expect(page.locator(box)).toHaveAttribute('data-outcome', 'ready', { timeout: 30_000 })
  42  |   await expect(page.locator(box)).toHaveAttribute('data-target', '1.00')
  43  |   await ready(page)
  44  |   await expect(page.getByTestId('printer-switch')).toContainText('Boxwood')
  45  | 
  46  |   const seen = await watched(page)
  47  |   // Only real states were named, in order, and the fill never went back.
  48  |   expect(seen.labels.length).toBeGreaterThanOrEqual(3)
  49  |   for (const label of seen.labels) expect(STEP_NAMES).toContain(label)
  50  |   const order = seen.labels.map(l => STEP_NAMES.indexOf(l))
  51  |   expect(order).toEqual([...order].sort((a, b) => a - b))
  52  |   const targets = seen.targets.map(Number)
  53  |   expect(targets).toEqual([...targets].sort((a, b) => a - b))
  54  |   expect(targets).toContain(0.5)
  55  |   expect(targets[targets.length - 1]).toBe(1)
  56  |   expect(seen.labels[seen.labels.length - 1]).toBe('Ready')
  57  | })
  58  | 
  59  | test('a stalled start stops the fill but the comet keeps lapping', async ({ page }) => {
  60  |   const printer = await usePrinter(page, PRESETS.idleHomed())
  61  |   printer.state.results['server.info'] = { klippy_state: 'startup' }
  62  |   await page.goto(PRINTER)
> 63  |   await expect(page.locator(box)).toHaveAttribute('data-logo', 'done', { timeout: 20_000 })
      |                                   ^ Error: expect(locator).toHaveAttribute(expected) failed
  64  |   const target = await page.locator(box).getAttribute('data-target')
  65  |   expect(target).toBe('0.50')
  66  |   const a = await rimPixels(page)
  67  |   await page.waitForTimeout(350)
  68  |   const b = await rimPixels(page)
  69  |   await page.waitForTimeout(350)
  70  |   const c = await rimPixels(page)
  71  |   expect(a).not.toBe('')
  72  |   expect(new Set([a, b, c]).size).toBeGreaterThan(1)
  73  |   // The fill did not creep on while it was stuck, and the splash still holds the page.
  74  |   expect(await page.locator(box).getAttribute('data-target')).toBe(target)
  75  |   await expect(page.locator('#muon-loader')).toHaveCount(1)
  76  |   expect((await watched(page)).labels).not.toContain('Ready')
  77  | })
  78  | 
  79  | test('a quick start still gives the wordmark its full time', async ({ page }) => {
  80  |   await usePrinter(page, PRESETS.idleHomed())
  81  |   await page.goto(PRINTER)
  82  |   await ready(page)
  83  |   const seen = await watched(page)
  84  |   expect(seen.shownAt).not.toBeNull()
  85  |   expect(seen.goneAt).not.toBeNull()
  86  |   // 0.4 s run-in + 3.6 s of printing, from when it was first shown.
  87  |   expect(seen.goneAt! - seen.shownAt!).toBeGreaterThanOrEqual(3900)
  88  |   expect(seen.labels).toContain('Ready')
  89  | })
  90  | 
  91  | test('with the printer unreachable the splash hands over to the real screen', async ({ page }) => {
  92  |   const printer = await usePrinter(page, PRESETS.idleHomed())
  93  |   printer.state.offline = true
  94  |   await page.goto(PRINTER)
  95  |   await expect(page.locator('#muon-loader')).toHaveCount(0, { timeout: 30_000 })
  96  |   await expect(page.getByTestId('connection-unreachable').or(page.getByTestId('connection-connecting'))).toBeVisible()
  97  |   const seen = await watched(page)
  98  |   expect(seen.labels).not.toContain('Ready')
  99  |   // It did not sit on its wordmark for the print time: this is not a start-up that finished.
  100 |   expect(seen.goneAt! - seen.shownAt!).toBeLessThan(15_000)
  101 | })
  102 | 
  103 | for (const theme of ['light', 'dark'] as const) {
  104 |   test(`${theme}: the splash is the colour of the page it hands over to`, async ({ page }) => {
  105 |     await page.addInitScript(t => { try { localStorage.setItem('muon3d.theme', t) } catch {} }, theme)
  106 |     const printer = await usePrinter(page, PRESETS.idleHomed())
  107 |     printer.state.results['server.info'] = { klippy_state: 'startup' }
  108 |     await page.goto(PRINTER)
  109 |     await expect(page.locator(box)).toBeVisible()
  110 |     const look = await page.locator('#muon-loader').evaluate(el => ({ bg: getComputedStyle(el).backgroundColor, canvasInside: !!el.querySelector('canvas') }))
  111 |     expect(look.canvasInside).toBe(true)
  112 |     expect(look.bg).toBe(theme === 'light' ? 'rgb(242, 242, 247)' : 'rgb(0, 0, 0)')
  113 |   })
  114 | }
  115 | 
  116 | test('it fits the screen: no sideways scroll, the rim inside the viewport', async ({ page }) => {
  117 |   const printer = await usePrinter(page, PRESETS.idleHomed())
  118 |   printer.state.results['server.info'] = { klippy_state: 'startup' }
  119 |   await page.goto(PRINTER)
  120 |   await expect(page.locator(box)).toBeVisible()
  121 |   const view = page.viewportSize()!
  122 |   const rect = await page.locator(`${box} canvas`).boundingBox()
  123 |   expect(rect!.x).toBeGreaterThanOrEqual(0)
  124 |   expect(rect!.x + rect!.width).toBeLessThanOrEqual(view.width)
  125 |   expect(rect!.y).toBeGreaterThanOrEqual(0)
  126 |   expect(rect!.y + rect!.height).toBeLessThanOrEqual(view.height)
  127 |   const label = await page.getByTestId('first-paint-label').boundingBox()
  128 |   expect(label!.x).toBeGreaterThanOrEqual(0)
  129 |   expect(label!.x + label!.width).toBeLessThanOrEqual(view.width)
  130 |   expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  131 | })
  132 | 
  133 | test.describe('reduced motion', () => {
  134 |   test.use({ colorScheme: 'dark' })
  135 | 
  136 |   test('a still rim and the finished wordmark: nothing moves, and it does not wait for the print', async ({ page }) => {
  137 |     await page.emulateMedia({ reducedMotion: 'reduce' })
  138 |     const printer = await usePrinter(page, PRESETS.idleHomed())
  139 |     printer.state.results['server.info'] = { klippy_state: 'startup' }
  140 |     await page.goto(PRINTER)
  141 |     await expect(page.locator(box)).toHaveAttribute('data-stage', '2')
  142 |     await expect(page.locator(box)).toHaveAttribute('data-animating', 'false')
  143 |     await expect(page.locator(box)).toHaveAttribute('data-logo', 'done')
  144 |     const a = await allPixels(page)
  145 |     await page.waitForTimeout(700)
  146 |     const b = await allPixels(page)
  147 |     expect(a).not.toBe('')
  148 |     expect(b).toBe(a)
  149 |     // Ready: it leaves at once, with no sweep and no wait for a print time.
  150 |     delete printer.state.results['server.info']
  151 |     const before = Date.now()
  152 |     await ready(page)
  153 |     expect(Date.now() - before).toBeLessThan(20_000)
  154 |     const seen = await watched(page)
  155 |     expect(seen.labels).not.toContain('Nearly there')
  156 |   })
  157 | })
  158 | 
```