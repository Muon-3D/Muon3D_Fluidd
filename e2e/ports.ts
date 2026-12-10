/**
 * The ports one e2e run uses. Parallel runs (one per worker or worktree) each
 * set their own, or they share a mock printer and a vite and collide:
 *
 *   E2E_PORT=8211 E2E_MOCK_PORT=7211 npm run test:e2e -- control/jobs
 */
export const VITE_PORT = Number(process.env.E2E_PORT || 8090)
export const MOCK_PORT = Number(process.env.E2E_MOCK_PORT || 7125)

export const E2E_HELP_PORT = Number(process.env.E2E_HELP_PORT || 8097)
export const E2E_HELP_MOCK_PORT = Number(process.env.E2E_HELP_MOCK_PORT || 7197)
// The reports flag-on suite (VITE_CONTROL_REPORTS, e2e/playwright.reports.config.ts): its own vite and mock printer.
export const REPORTS_PORT = Number(process.env.E2E_REPORTS_PORT || 8101)
export const REPORTS_MOCK_PORT = Number(process.env.E2E_REPORTS_MOCK_PORT || 7201)
