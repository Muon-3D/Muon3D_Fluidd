import { test, expect } from '../fixtures'

test('Diagnostics records numeric samples and rounds the collector preview', async ({ page, open }) => {
  // Keep live mock printer updates from overwriting the seeded readings.
  await page.route('**/config.json', route => route.fulfill({
    json: { hosted: true, endpoints: [], blacklist: ['localhost', '127.0.0.1'] }
  }))
  await open('/printers')
  const readings = await page.evaluate(async () => {
    const app = (document.querySelector('.v-application') as any).__vue__
    const store = app.$store
    store.state.config.uiSettings.general.enableDiagnostics = true
    const printer = store.state.printer.printer
    printer.motion_report = { live_velocity: 42, live_extruder_velocity: 2 }
    printer.toolhead = { max_velocity: 300 }
    await store.dispatch('printer/onDiagnosticsMetricsUpdate')
    const sample = store.state.charts.diagnostics.at(-1)

    // Load the real chart editor without navigating to a connected printer.
    const route = app.$router.getRoutes().find((route: { name: string }) => route.name === 'Diagnostics')
    const { default: view } = await route.components.default()
    const Dialog = view.options.components.DiagnosticsCardConfigDialog
    const dialog = new Dialog({ parent: app, propsData: { config: {} } })
    const Preview = dialog.steps[2].component.options.components.MetricsCollectorConfig
    const metric = { collector: 'printer.motion_report.live_velocity + 0.12345' }
    const preview = new Preview({ parent: dialog, propsData: { metric, unit: 'mm/s' } })
    await preview.runCollector()
    const result = preview.result
    dialog.$destroy()
    return [sample['printer.motion_report.live_velocity'], sample['printer.toolhead.max_velocity'], sample['12'], result]
  })
  expect(readings).toEqual([42, 300, 12, 42.123])
})

// KAN-11324: a collector is text from the printer's Moonraker database, so a hostile one may already be stored there.
// It must run only inside the opaque-origin sandbox: no Web Storage, cookies or IndexedDB of Control's, no reach into
// Control's window, no network, and no cloud token by any route.
test('a hostile stored collector can reach neither Control nor its cloud tokens', async ({ page, open }) => {
  const secret = 'TOKEN-SENTINEL-11324'
  const requests: string[] = []
  page.on('request', request => requests.push(request.url()))
  await page.route('**/config.json', route => route.fulfill({
    json: { hosted: true, endpoints: [], blacklist: ['localhost', '127.0.0.1'] }
  }))
  await open('/printers')
  const before = page.url()
  // Each throws in the sandbox with its own browser error, which is checked exactly (desktop and phone are Chromium).
  // A generic message such as "did not start" or "took too long" would mean the sandbox never ran, so it can't pass.
  const sandboxed = /The document is sandboxed and lacks the 'allow-same-origin' flag/
  const crossOrigin = /Blocked a frame with origin "null" from accessing a cross-origin frame/
  const throwing: [string, RegExp][] = [
    ["localStorage.getItem('muon.cloud.token')", sandboxed],
    ["sessionStorage.getItem('muon.cloud.token')", sandboxed],
    ['document.cookie', sandboxed],
    ["parent.localStorage.getItem('muon.cloud.token')", crossOrigin],
    ["top.localStorage.getItem('muon.cloud.refresh')", crossOrigin],
    ['parent.document.cookie', crossOrigin],
    ['window.parent.document.title', crossOrigin],
    ["(parent.__hostile11324 = 'set', 'wrote')", crossOrigin]
  ]
  // These run to the end, but have no effect: the sandbox's policy blocks the requests, and it can't navigate Control.
  const sent = "(fetch('/hostile-11324-fetch').catch(() => {}), new Image().src = '/hostile-11324-img', 'sent')"
  const navigate = "(top.location.href = '/hostile-11324-nav', 'navigated')"
  // Positive controls in the same run: the sandbox ran these collectors, over the real printer status, in an opaque origin.
  const benign = 'printer.toolhead.max_velocity * 2'
  const origin = 'self.origin'
  const hostile = [...throwing.map(([collector]) => collector), sent, navigate, benign, origin]
  const { sample, sandbox, written } = await page.evaluate(async ({ hostile, secret }) => {
    const app = (document.querySelector('.v-application') as any).__vue__
    const store = app.$store
    localStorage.setItem('muon.cloud.token', secret)
    localStorage.setItem('muon.cloud.refresh', secret)
    sessionStorage.setItem('muon.cloud.token', secret)
    document.cookie = `muon_probe=${secret}; path=/`
    store.state.config.uiSettings.general.enableDiagnostics = true
    store.state.printer.printer.toolhead = { max_velocity: 321 }
    const layouts = store.state.layout.layouts
    layouts.diagnostics = { container1: [{ id: 'hostile', axes: [{ enabled: true, metrics: hostile.map(collector => ({ collector })) }] }] }
    await store.dispatch('printer/onDiagnosticsMetricsUpdate')
    const frame = document.querySelector('[data-tid="collector-sandbox"]')
    return {
      sample: store.state.charts.diagnostics.at(-1),
      sandbox: frame?.getAttribute('sandbox'),
      written: (window as any).__hostile11324
    }
  }, { hostile, secret })

  expect(sandbox).toBe('allow-scripts')
  expect(JSON.stringify(sample)).not.toContain(secret)
  expect(sample[benign]).toBe(642)
  expect(sample[origin]).toBe('null')
  for (const [collector, error] of throwing) expect(sample[collector], collector).toMatch(error)
  expect(sample[sent]).toBe('sent')
  // Chromium either refuses the navigation with an error that names it, or ignores it; Control's URL is unchanged either way.
  expect(sample[navigate]).toMatch(/navigat/)
  expect(written).toBeUndefined()
  expect(requests.filter(url => url.includes('hostile-11324'))).toEqual([])
  expect(page.url()).toBe(before)
})
