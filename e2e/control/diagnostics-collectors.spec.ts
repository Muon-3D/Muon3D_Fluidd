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
