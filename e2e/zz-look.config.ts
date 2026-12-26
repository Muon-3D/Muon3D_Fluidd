/** Pictures and measurements of the stage's two looks (feat/stage-look). Not part of the test run. */
import base from './playwright.config'
import { VITE_PORT } from './ports'
const webkit = !!process.env.WEBKIT
const soft = !!process.env.E2E_SOFTWARE_GL
export default {
  ...base,
  testDir: process.env.DIR || './zz-look',
  testIgnore: [],
  workers: 1,
  retries: 0,
  outputDir: process.env.PW_OUT || '../test-results',
  globalSetup: undefined,
  projects: [webkit ? { name: 'webkit', use: { viewport: { width: 1440, height: 900 } } } : base.projects![process.env.PHONE ? 1 : 0]],
  use: {
    ...base.use,
    baseURL: `http://localhost:${VITE_PORT}`,
    screenshot: 'off' as const,
    trace: 'off' as const,
    ...(webkit ? { browserName: 'webkit' as const } : { channel: 'chromium' }),
    launchOptions: webkit ? {} : { args: soft ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu'] : ['--use-gl=angle', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }
  },
  webServer: undefined
}
