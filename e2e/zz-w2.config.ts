// Scratch (not committed): the e2e config without the warm-up, for a vite already running.
import base from './playwright.config'
export default { ...base, globalSetup: undefined, webServer: undefined, workers: 2 }
