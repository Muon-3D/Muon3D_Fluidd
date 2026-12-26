/** Local only, never committed: this one spec, closed off. */
import base from './playwright.connections.config'
export default { ...base, globalSetup: undefined, workers: 1, retries: 0, globalTimeout: 0, use: { ...base.use, proxy: { server: 'http://127.0.0.1:9', bypass: 'localhost,127.0.0.1,[::1]' } }, projects: base.projects!.filter(p => p.name !== 'firefox').map(p => ({ ...p, testMatch: ['**/connections/ask-the-printer.spec.ts'] })) }
