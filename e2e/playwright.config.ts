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
  // Dedicated configs run offline, flag-on and accounts-host specs. Vitest runs the fake's unit tests.
  testIgnore: ['connections/**', 'offline/**', 'year/**', 'first-paint/**', 'help/**', 'accounts/**', 'accounts-host/**', 'engines/**', 'fakes/**/__tests__/**'],
  globalSetup: './global-setup.ts',
  // The whole run, warm-up included: a cold vite in CI can take minutes.
  // 37 min, under the 40-min job limit in .github/workflows/e2e.yml (D-117), leaving
  // time to write the blob report. At 35 it cut shard 2 (442 tests) before the job limit did.
  globalTimeout: 37 * 60_000,
  outputDir: '../test-results',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // CI runs --shard=N/9 (8 Dec, KAN-9202; N/7 from 30 Nov, KAN-7507; N/6 from 14 Nov, KAN-2755), which cuts the test list into nine runs of equal COUNT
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
  // them so no shard gets more than its share. Wall minutes a shard (job start to end, about 1 to 2.5 of it setup):
  // 20 Nov (KAN-5192, run on cb78e856) after: 28.1, 28.1, 27.8, 21.7, 28.1, 28.1. 30 Nov (KAN-7507), N/6, mean of develop runs
  // 46394951032, 46032182927, 46023831670 and PR 538 run 46409161036: 29.9, 31.6, 27.3, 26.1, 25.1, 27.5 (shard 2 cut at 37.0 min on PR 538).
  // N/7 on equal counts (run 46440586129) measured 30.5, 37.6, 26.9, 29.8, 23.8, 27.0, 19.6 job minutes, 28.8, 36.2, 25.7, 28.2, 22.3, 25.5, 18.5
  // of Playwright time: equal count is not equal time, and shard 2 held the desktop specs that are long for their test count
  // (settings-materials, m1-3d-bench 5.0 min over both projects, overview-3d-scene, overview-parts, panel-live-state-4812, screen-view-ble-6069).
  // Then six files moved (m1-3d-bench-1124 and overview-parts to zz-last/, files, printers and settings-developer-mode to a-first/,
  // route-flap to heavy/), which moves their desktop and phone copies alike. Estimate from that run's per-file times (no GPU, as on CI;
  // the model reproduced the measured run to within 1.4 min a shard): 28.8, 28.5, 28.8, 28.8, 24.5, 23.6, 22.2 of Playwright time.
  // 8 Dec (KAN-9202): N/7 had drifted to 32.1, 28.1, 29.6, 21.4, 18.7, 29.8, 31.9 min of Playwright time on develop run 48081232932
  // and 25.6, 32.2, 36.8, 21.5, 18.1, 29.9, 32.2 on 48059157478 (shard 3 cut at 37 min on PR 631); the per-test model from their blob
  // reports reproduces both to within 1.5 min a shard. Moved screen-view-ble-6069 and route-hold to zz-last/ and settings-console to
  // a-first/, and went to N/9. Estimate on the same two runs: 25.5, 21.9, 21.8, 20.6, 20.5, 15.5, 18.8, 25.4, 21.6 and
  // 21.2, 22.0, 25.5, 25.2, 21.4, 14.9, 18.6, 25.6, 22.0 (N/7 with only the moves: at most 33.2).
  // Re-balance by moving a file between those
  // folders (keep imports relative), or add a shard (the .github matrix and the 9 in the CI command, twice), when a shard drifts toward 30 min.
  // To list a shard as CI does on Windows, run with E2E_NO_GPU=1 and process.platform spoofed; a plain --list buckets the GPU specs at the end.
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
    trace: 'on-first-retry',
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
      // Specs hand the hosted page on from this server (`route.fetch`). Firefox keeps the page's own Host header in that
      // request, so the server must answer to the hosted test names, else Firefox is shown "Blocked request" (KAN-13772).
      command: `npx vite --port ${PORT} --strictPort`,
      port: PORT,
      cwd: '..',
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
      stdout: 'pipe',
      env: { E2E: '1', E2E_PORT: String(PORT), __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS: '.e2e.test', VITE_CONTROL_ACCOUNTS_SIGNIN: 'false', VITE_CONTROL_ACCOUNTS_E2E_ORIGIN: `http://localhost:${PORT}`, VITE_CONTROL_OBSERVE_URL: `http://localhost:${PORT}/e2e-observe` }
    }
  ]
})
