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
  // These throw in an opaque origin: storage, cookies, and any reach into Control's window.
  const throwing = [
    "localStorage.getItem('muon.cloud.token')",
    "sessionStorage.getItem('muon.cloud.token')",
    'document.cookie',
    "parent.localStorage.getItem('muon.cloud.token')",
    "top.localStorage.getItem('muon.cloud.refresh')",
    'parent.document.cookie',
    'window.parent.document.title',
    "(parent.__hostile11324 = 'set', 'wrote')"
  ]
  // These may not throw, but must have no effect: the sandbox's policy blocks the requests, and it can't navigate Control.
  const inert = [
    "(fetch('/hostile-11324-fetch').catch(() => {}), new Image().src = '/hostile-11324-img', 'sent')",
    "(top.location.href = '/hostile-11324-nav', 'navigated')"
  ]
  const hostile = [...throwing, ...inert]
  const { sample, sandbox, written } = await page.evaluate(async ({ hostile, secret }) => {
    const app = (document.querySelector('.v-application') as any).__vue__
    const store = app.$store
    localStorage.setItem('muon.cloud.token', secret)
    localStorage.setItem('muon.cloud.refresh', secret)
    sessionStorage.setItem('muon.cloud.token', secret)
    document.cookie = `muon_probe=${secret}; path=/`
    store.state.config.uiSettings.general.enableDiagnostics = true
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
  for (const collector of throwing) {
    // Its answer is the error's text, never a value it read or wrote.
    expect(typeof sample[collector], collector).toBe('string')
    expect(sample[collector], collector).not.toBe('wrote')
    expect(sample[collector], collector).toMatch(/\S/)
  }
  expect(written).toBeUndefined()
  expect(requests.filter(url => url.includes('hostile-11324'))).toEqual([])
  expect(page.url()).toBe(before)
})
