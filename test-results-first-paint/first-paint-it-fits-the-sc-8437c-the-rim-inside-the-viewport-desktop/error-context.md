# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: first-paint.spec.ts >> it fits the screen: no sideways scroll, the rim inside the viewport
- Location: e2e\first-paint\first-paint.spec.ts:116:1

# Error details

```
Test timeout of 90000ms exceeded.
```

```
Error: locator.boundingBox: Test timeout of 90000ms exceeded.
Call log:
  - waiting for locator('[data-tid=first-paint] canvas')

```

# Page snapshot

```yaml
- generic [ref=e3]:
  - navigation [ref=e4]:
    - navigation "Pages" [ref=e6]:
      - link "All printers G P" [ref=e7] [cursor=pointer]:
        - /url: /
        - generic [ref=e13]: All printers
        - generic [ref=e14]: G P
      - link "Library G B" [ref=e15] [cursor=pointer]:
        - /url: /library
        - generic [ref=e18]: Library
        - generic [ref=e19]: G B
      - link "Overview G O" [ref=e21] [cursor=pointer]:
        - /url: /boxwood-367a
        - generic [ref=e25]: Overview
        - generic [ref=e26]: G O
      - link "Jobs G J" [ref=e27] [cursor=pointer]:
        - /url: /boxwood-367a/jobs
        - generic [ref=e32]: Jobs
        - generic [ref=e33]: G J
      - link "Control G C" [ref=e34] [cursor=pointer]:
        - /url: /boxwood-367a/control
        - generic [ref=e37]: Control
        - generic [ref=e38]: G C
      - link "Maintenance G M" [ref=e39] [cursor=pointer]:
        - /url: /boxwood-367a/maintenance
        - generic [ref=e42]: Maintenance
        - generic [ref=e43]: G M
      - link "Settings G S" [ref=e44] [cursor=pointer]:
        - /url: /boxwood-367a/settings
        - generic [ref=e48]: Settings
        - generic [ref=e49]: G S
      - group "Tools" [ref=e50]:
        - link "Console G T" [ref=e52] [cursor=pointer]:
          - /url: /boxwood-367a/console
          - generic [ref=e55]: Console
          - generic [ref=e56]: G T
        - link "Files G F" [ref=e57] [cursor=pointer]:
          - /url: /boxwood-367a/configure
          - generic [ref=e60]: Files
          - generic [ref=e61]: G F
      - button "Connected locally localhost:7125" [ref=e64] [cursor=pointer]:
        - generic [ref=e65]:
          - generic [ref=e66]: Connected locally
          - generic [ref=e72]: localhost:7125
  - banner [ref=e73]:
    - generic [ref=e74]:
      - link "All printers" [ref=e75] [cursor=pointer]:
        - /url: /
        - generic [ref=e76]: MUON3D
      - button "Switch printer" [ref=e78] [cursor=pointer]:
        - generic [ref=e80]:
          - generic [ref=e81]: Boxwood
          - generic [ref=e82]: Klipper Startup
      - button "Search or run a command" [ref=e87] [cursor=pointer]:
        - generic [ref=e92]: Ctrl K
      - generic [ref=e93]:
        - button [ref=e95] [cursor=pointer]
        - button "Quick actions" [ref=e101] [cursor=pointer]
        - button "Notices, 1 unread" [ref=e104] [cursor=pointer]:
          - generic [ref=e108]: "1"
        - switch "Dark mode" [checked] [ref=e109] [cursor=pointer]
        - button "Sign in" [ref=e120] [cursor=pointer]
      - button "Emergency Stop" [disabled] [ref=e123]: E-STOP
  - main [ref=e127]:
    - generic [ref=e129]:
      - generic [ref=e131]:
        - generic [ref=e132]:
          - generic [ref=e133]:
            - heading "Boxwood" [level=1] [ref=e134]
            - generic [ref=e135]: Not ready
          - paragraph [ref=e137]: Connected locally
        - generic [ref=e138]:
          - generic [ref=e139]:
            - button "Upload" [ref=e140] [cursor=pointer]
            - link "Print a file" [ref=e144] [cursor=pointer]:
              - /url: /boxwood-367a/jobs
          - button "Options for muon-boxwood-367a" [ref=e149] [cursor=pointer]
      - generic [ref=e154]:
        - generic [ref=e155]:
          - heading "Overview" [level=1] [ref=e156]
          - button "Edit" [ref=e158] [cursor=pointer]
        - generic [ref=e159]:
          - generic [ref=e168]:
            - generic [ref=e169]:
              - generic [ref=e170]: Print job
              - paragraph [ref=e172]: Nothing is printing. Pick something to print again, or drop a file here.
              - generic [ref=e173]:
                - generic [ref=e174]:
                  - generic [ref=e180]:
                    - generic [ref=e181]: calibration_cube
                    - generic [ref=e182]: printed yesterday
                  - button "Print" [disabled] [ref=e183]
                - generic [ref=e184]:
                  - generic [ref=e190]:
                    - generic [ref=e191]: benchy_0.16mm_PETG
                    - generic [ref=e192]: printed 2 days ago
                  - button "Print" [disabled] [ref=e193]
                - generic [ref=e194]:
                  - generic [ref=e200]:
                    - generic [ref=e201]: fan_duct_v3
                    - generic [ref=e202]: printed 3 days ago
                  - button "Print" [disabled] [ref=e203]
              - link "All jobs" [ref=e204] [cursor=pointer]:
                - /url: /boxwood-367a/jobs
            - button "More for Print job" [ref=e206] [cursor=pointer]
          - generic [ref=e213]:
            - generic [ref=e214]:
              - generic [ref=e215]: Filament
              - generic [ref=e217]:
                - 'button "Filament: No material loaded. Set material and colour" [disabled] [ref=e219]':
                  - generic [ref=e225]:
                    - generic [ref=e226]: No material loaded
                    - generic [ref=e230]: Press to set the material and colour
                - generic [ref=e231]:
                  - button "Change filament" [disabled] [ref=e232]
                  - button "Load" [disabled] [ref=e233]
                  - button "Unload" [disabled] [ref=e234]
            - button "More for Filament" [ref=e236] [cursor=pointer]
          - generic [ref=e243]:
            - button "Hotend controls" [disabled] [ref=e244] [cursor=pointer]:
              - generic [ref=e245]: Hotend
              - generic [ref=e249]: —
            - button "More for Hotend" [ref=e251] [cursor=pointer]
          - generic [ref=e258]:
            - button "Bed controls" [disabled] [ref=e259] [cursor=pointer]:
              - generic [ref=e260]: Bed
              - generic [ref=e264]: —
            - button "More for Bed" [ref=e266] [cursor=pointer]
          - generic [ref=e274]:
            - generic [ref=e275]:
              - generic [ref=e278]: Position
              - button "Motors off" [disabled] [ref=e279]
              - generic [ref=e283]: Not homed
            - generic [ref=e284]:
              - generic [ref=e285]:
                - generic [ref=e286]:
                  - generic [ref=e287]: X
                  - button "Home X" [disabled] [ref=e288]
                - generic [ref=e291]: not homed
              - generic [ref=e292]:
                - generic [ref=e293]:
                  - generic [ref=e294]: "Y"
                  - button "Home Y" [disabled] [ref=e295]
                - generic [ref=e298]: not homed
              - generic [ref=e299]:
                - generic [ref=e300]:
                  - generic [ref=e301]: Z
                  - button "Home Z" [disabled] [ref=e302]
                - generic [ref=e305]: not homed
          - generic [ref=e309]:
            - generic [ref=e310]: Print mode
            - generic [ref=e314]:
              - generic [ref=e315]: Not available on this printer
              - generic [ref=e316]: No print modes set up.
          - generic [ref=e319]:
            - generic [ref=e320]:
              - generic [ref=e321]:
                - generic [ref=e324]: Temperatures
                - radiogroup "Time shown" [ref=e325]:
                  - radio "5m" [ref=e326] [cursor=pointer]
                  - radio "15m" [checked] [ref=e328] [cursor=pointer]
                  - radio "20m" [ref=e330] [cursor=pointer]
              - generic [ref=e332]:
                - img "Temperature history. Hover or touch the graph for exact readings." [ref=e333]
                - group "Temperature series"
            - button "More for Temperatures" [ref=e336] [cursor=pointer]
          - generic [ref=e344]:
            - generic [ref=e345]:
              - heading "Trackpad" [level=2] [ref=e346]
              - button "More for Movement" [ref=e350] [cursor=pointer]
            - paragraph [ref=e355]: Klipper is not ready
          - generic [ref=e361]:
            - generic [ref=e362]:
              - generic [ref=e363]: Jog
              - generic [ref=e367]:
                - group "Move the head" [ref=e368]:
                  - button "Head back" [disabled] [ref=e369]
                  - button "Head left" [disabled] [ref=e372]
                  - button "Head right" [disabled] [ref=e376]
                  - button "Head forward" [disabled] [ref=e379]
                - group "Move the plate" [ref=e382]:
                  - button "Plate up (Z+)" [disabled] [ref=e383]:
                    - generic [ref=e386]: Plate up
                  - button "Plate down (Z−)" [disabled] [ref=e387]:
                    - generic [ref=e390]: Plate down
              - radiogroup "Step" [ref=e391]:
                - radio "0.1 mm" [disabled] [ref=e392]
                - radio "1 mm" [checked] [disabled] [ref=e394]
                - radio "10 mm" [disabled] [ref=e396]
                - radio "100 mm" [disabled] [ref=e398]
              - generic [ref=e400]: Klipper is not ready
            - button "More for Jog" [ref=e402] [cursor=pointer]
          - generic [ref=e410]:
            - generic [ref=e411]: Lighting
            - generic [ref=e416]:
              - generic [ref=e417]: Not available on this printer
              - generic [ref=e418]: The M1 light strips are set through its LED_MODE command, which this printer has not reported.
          - generic [ref=e421]:
            - generic [ref=e422]:
              - generic [ref=e423]: Quick commands
              - generic [ref=e427]:
                - button "Home all" [disabled] [ref=e428]
                - button "All commands" [ref=e432] [cursor=pointer]
              - paragraph [ref=e436]: Klipper is not ready
            - button "More for Quick commands" [ref=e438] [cursor=pointer]
        - status [ref=e443]
  - contentinfo [ref=e444]:
    - generic [ref=e445]:
      - text: Muon3D Control v1.31.0-rc.7-24bf131 ·
      - link "Licences" [ref=e446] [cursor=pointer]:
        - /url: /licences.html
```

# Test source

```ts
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
  63  |   await expect(page.locator(box)).toHaveAttribute('data-logo', 'done', { timeout: 20_000 })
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
> 122 |   const rect = await page.locator(`${box} canvas`).boundingBox()
      |                                                    ^ Error: locator.boundingBox: Test timeout of 90000ms exceeded.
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