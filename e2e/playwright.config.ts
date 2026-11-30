import { defineConfig, devices } from '@playwright/test'
import { MOCK_PORT, VITE_PORT } from './ports'

/**
 * End-to-end tests for Control and the Library (Jack, 5 Nov 2026: what the
 * user sees and does matters most; no page is done until its e2e tests pass).
 *
 * Control runs from vite against a mock Moonraker (e2e/mock/moonraker.py, a
 * mid-print M1 on E2E_MOCK_PORT, default :7125; see ports.ts). The model service
 * and the console are faked per test with page.route (e2e/fakes), so every
 * test owns its data. Two sizes: desktop and phone.
 */
const PORT = VITE_PORT

export default defineConfig({
  testDir: '.',
  // e2e/offline needs a production build and its own config (playwright.offline.config.ts).
  testIgnore: ['offline/**', 'year/**', 'first-paint/**', 'accounts/**'], // e2e/year, e2e/first-paint and e2e/accounts run with their flags on: playwright.year.config.ts, playwright.first-paint.config.ts, playwright.accounts.config.ts
  globalSetup: './global-setup.ts',
  // The whole run, warm-up included: a cold vite in CI can take minutes.
  // 37 min, under the 40-min job limit in .github/workflows/e2e.yml (D-117), leaving
  // time to write the blob report. At 35 it cut shard 2 (442 tests) before the job limit did.
  globalTimeout: 37 * 60_000,
  outputDir: '../test-results',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // CI runs --shard=N/7 (30 Nov, KAN-7507; N/6 from 14 Nov, KAN-2755: shard 1 of 4 reached the 37 min limit), which cuts the test list into seven runs of equal COUNT
  // in file order (skipped tests count too), not equal time: the list is the desktop project then the phone project, each
  // in path order, so shard 4 now holds the end of desktop and the start of phone. Playwright first buckets tests by their worker options
  // (a worker-scoped test.use such as launchOptions puts a whole file in a bucket of its own, and every file with the same
  // override joins it), so those files land at the END of their project, whatever their path (KAN-4847: nine 3D specs made a shard run
  // 35 of its 37 min, and any slow runner then cut the Library specs at the end of it; KAN-5192: the two panel-4812 specs and the
  // i542 shots did it again with an unconditional launchOptions). Don't put a worker-scoped override
  // in a spec for every environment; guard it to the host that needs it, as m1-live-states and overview do with GPU.
  // Within a bucket the order is the path, so a folder name is a position: control/a-first/ sorts into the first slice of a
  // project, control/heavy/ and control/stage/ into the middle and later ones, control/p-mid/ just before the p files, and
  // control/zz-last/ into the last slice. The folder says where the specs run, not that they are heavy: the slow specs are spread over
  // them so no shard gets more than its share. Wall minutes a shard (job start to end, about 2.5 of it setup):
  // 20 Nov (KAN-5192, run on cb78e856) after: 28.1, 28.1, 27.8, 21.7, 28.1, 28.1. 30 Nov (KAN-7507), N/6, mean of develop runs
  // 46394951032, 46032182927, 46023831670 and PR 538 run 46409161036: 29.9, 31.6, 27.3, 26.1, 25.1, 27.5 (shard 2 cut at 37.0 min on PR 538;
  // single runs ranged 21.6 to 36.1 on runner noise). After, N/7, the same timings re-cut into seven equal-count slices (estimate):
  // 26.0, 27.2, 25.0, 23.2, 22.4, 22.2, 23.9. Re-balance by moving a file between those
  // folders (keep imports relative), or add a shard (the .github matrix and the 7 in the CI command, twice), when a shard drifts toward 30 min.
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  // Two retries in CI (14 Nov): on the 2-core runner one or two heavy tests a run time out on both of two tries
  // under load (a different one each run: ble-chooser:97, history:169, settings-3d-model...), while a real
  // failure fails all three. The report still lists them as flaky.
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never', outputFolder: '../playwright-report' }]] : 'list',
  use: {
    // Control marks elements for tests with data-tid.
    testIdAttribute: 'data-tid',
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    colorScheme: 'dark',
    // E2E_SOFTWARE_GL=1: draw WebGL on SwiftShader as a CI runner (no GPU) does, to reproduce its starvation locally.
    ...(process.env.E2E_SOFTWARE_GL ? { launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu'] } } : {})
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } }
  ],
  webServer: [
    {
      command: `${process.env.PYTHON || 'python'} e2e/mock/moonraker.py ${MOCK_PORT}`,
      port: MOCK_PORT,
      cwd: '..',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000
    },
    {
      command: `npx vite --port ${PORT} --strictPort`,
      port: PORT,
      cwd: '..',
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
      stdout: 'pipe',
      env: { E2E: '1', E2E_PORT: String(PORT) }
    }
  ]
})
