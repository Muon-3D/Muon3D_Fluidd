/**
 * KAN-9666: the passkey step-up in the cookie mode, on the https://control.muon3d.com console origin.
 *
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 */
import { stepUpTests } from './cookie-passkey-step-up.shared'

stepUpTests('https://control.muon3d.com')
