/**
 * KAN-9666: the passkey step-up in the cookie mode, on the https://app.muon3d.com console origin.
 *
 * @vitest-environment-options { "url": "https://app.muon3d.com/" }
 */
import { stepUpTests } from './cookie-passkey-step-up.shared'

stepUpTests('https://app.muon3d.com')
