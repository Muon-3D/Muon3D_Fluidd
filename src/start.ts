/**
 * The first script (KAN-13770). Small on purpose: it asks what has to come from the network anyway while the app, many
 * times its size, is still being fetched, and then starts the app (main.ts).
 *
 * Nothing of the app may be imported here: whatever this file reaches is fetched before anything can happen.
 */
// A return from accounts is taken off the address before anything else runs (KAN-7197).
import './services/muon-cloud/early-callback'
import './services/scrub-printer-credentials'
import { startSession } from './services/startup/session-start'

if (window.muonStartup?.pending() !== false) startSession()

// In a build the page says when the loader has been drawn and the styles are there (vite.config.startup.ts).
Promise.resolve(window.muonAppMayStart)
  .then(() => {
    if (window.muonStartup?.pending() !== false) return import('./main')
  })
  .catch((error) => {
    if (!window.muonStartFailed) throw error
    window.muonStartFailed()
  })
