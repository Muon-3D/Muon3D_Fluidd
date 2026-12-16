// Run against local nginx or the deployed site. Verify the actual HTML and headers together.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chromium } from 'playwright'

const origin = process.argv[2] || 'https://control.muon3d.com'
for (const path of ['/', '/index.html', '/library', '/boxwood-367a/jobs']) {
  const response = await fetch(origin + path, { redirect: 'error' })
  assert.equal(response.status, 200, path)
  assert.match(response.headers.get('content-type'), /^text\/html/)
  assert.match(response.headers.get('strict-transport-security'), /max-age=[1-9]/)
  const policy = response.headers.get('content-security-policy')
  assert.ok(policy, `Missing CSP on ${path}`)
  const scripts = policy.split(';').map(s => s.trim()).find(s => s.startsWith('script-src '))
  assert.ok(scripts)
  assert.match(policy, /object-src 'none'/)
  assert.match(policy, /base-uri 'none'/)
  assert.match(policy, /frame-ancestors 'self'/)
  const html = await response.text()
  const hashes = Array.from(html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi), ([, code]) =>
    "'sha256-" + createHash('sha256').update(code.replace(/\r\n?/g, '\n')).digest('base64') + "'")
  assert.equal(hashes.length, 3, path)
  assert.deepEqual(scripts.split(/\s+/).sort(), ['script-src', "'self'", "'wasm-unsafe-eval'", ...hashes].sort(), path)
  console.log(path, 'CSP and HSTS OK')
}

// Exercise the production bootstrap with Chromium enforcing the response policy.
if (process.argv[2]) {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' })
    const violations = []
    page.on('console', msg => {
      if (/content security policy/i.test(msg.text())) violations.push(msg.text())
    })
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) return route.abort()
      if (url.pathname === '/muon/lan-printers.json') return route.fulfill({ json: [] })
      if (url.pathname === '/config.json') return route.fulfill({ json: { hosted: true, endpoints: [], blacklist: ['127.0.0.1'] } })
      return route.continue()
    })
    await page.goto(origin)
    await page.locator('.v-application').waitFor()
    await page.locator('#muon-loader').waitFor({ state: 'detached' })
    // Exercise both production consumers under the actual response header.
    // Seed the store locally so this check needs no printer or account.
    const readings = await page.evaluate(async () => {
      const app = document.querySelector('.v-application').__vue__
      const store = app.$store
      store.state.config.uiSettings.general.enableDiagnostics = true
      const printer = store.state.printer.printer
      printer.motion_report = { live_velocity: 42, live_extruder_velocity: 2 }
      printer.toolhead = { max_velocity: 300 }
      await store.dispatch('printer/onDiagnosticsMetricsUpdate')
      const sample = store.state.charts.diagnostics.at(-1)

      // Load the real chart editor without navigating to a connected printer.
      const route = app.$router.getRoutes().find(route => route.name === 'Diagnostics')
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
    assert.deepEqual(readings, [42, 300, 12, 42.123])
    assert.deepEqual(violations, [])
    console.log('Diagnostics samples and collector preview OK')
  } finally {
    await browser.close()
  }
}
