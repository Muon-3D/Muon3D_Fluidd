import { defineConfig } from '@playwright/test'
import base from './playwright.config'

/**
 * `npm run m1:placeholder`: renders the live M1's first frame for the
 * Overview's placeholder (KAN-2126, e2e/tools/m1-placeholder.gen.ts). Not a
 * test suite and not run in CI (it needs the real GPU). Same dev server and
 * mock printer as the e2e run; set E2E_PORT / E2E_MOCK_PORT to run beside one.
 */
export default defineConfig({
  ...base,
  testMatch: '**/tools/*.gen.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  projects: [base.projects![0]]
})
