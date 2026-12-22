import { currentPrinterAccess, AccessUnavailable } from '@/services/muon-access/api'
import type { AccessState } from '@/services/muon-access/api'

/**
 * Who sees the hotspot's password and join code (KAN-9222, I-890, D-272).
 *
 * They follow the printer's access mode (`muon_access` `entry`):
 *
 * - Open, the default: anyone who reaches Control sees them.
 * - Protected / locked-down: only the owner and members (`you.level` of
 *   `member` or `admin`) see them. A guest, signed in or not, does not.
 *
 * A printer whose MuonOS predates `muon_access` has no access mode and is
 * Open. If the printer is asked and does not answer, nothing is known, and a
 * secret is never shown on a guess. The printer is the one that enforces
 * access; this only keeps the secret off the screen.
 */
export type SecretAccess = 'shown' | 'hidden'

export function secretAccess (state: Pick<AccessState, 'entry'> & { you: Pick<AccessState['you'], 'level'> } | null): SecretAccess {
  if (!state) return 'hidden'
  if (state.entry === 'open') return 'shown'
  if (state.entry === 'protected') return state.you.level === 'member' || state.you.level === 'admin' ? 'shown' : 'hidden'
  return 'hidden'
}

/** Ask the active printer. Unavailable `muon_access` means Open; any other failure hides. */
export async function readSecretAccess (): Promise<SecretAccess> {
  try {
    return secretAccess(await currentPrinterAccess().get())
  } catch (err) {
    return err instanceof AccessUnavailable ? 'shown' : 'hidden'
  }
}
