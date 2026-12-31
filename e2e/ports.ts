/**
 * The ports one e2e run uses. Parallel runs (one per worker or worktree) each
 * set their own, or they share a mock printer and a vite and collide:
 *
 *   E2E_PORT=8211 E2E_MOCK_PORT=7211 npm run test:e2e -- control/jobs
 */
export const VITE_PORT = Number(process.env.E2E_PORT || 8090)
export const MOCK_PORT = Number(process.env.E2E_MOCK_PORT || 7125)
/**
 * Vite for a `route.fetch` with `maxRetries`. Under load it resets a connection, and only a plain reset is tried again: by
 * the name "localhost" the error begins with the refusal of ::1, the module is lost and the page never starts.
 */
export const VITE_ORIGIN = `http://127.0.0.1:${VITE_PORT}`

export const E2E_HELP_PORT = Number(process.env.E2E_HELP_PORT || 8097)
export const E2E_HELP_MOCK_PORT = Number(process.env.E2E_HELP_MOCK_PORT || 7197)
