/**
 * Which `/setup` screen shows, as a pure function of the printer's state and
 * this tab's flags (05-phone-setup-page.md §5). It is the only place that
 * decides; the page keeps no step order of its own.
 */
import type { SetupGate, SetupLocal } from './state'
import { isSettledPhase } from './types'
import type { SetupState, StepId } from './types'

/** The order steps always run in (01-flow.md §2). */
export const STEP_ORDER: StepId[] = ['language', 'network', 'name', 'update', 'remote', 'ready']

export type ScreenId =
  | 'S0' // Connecting
  | 'S1' // Start
  | 'S3' // Wi-Fi
  | 'S4' // Joining
  | 'S4r' // Join result, and the region line (§3.1)
  | 'S5' // Name, update and remote access
  | 'S5u' // Updating
  | 'S6' // Link code
  | 'S7' // At the printer
  | 'S7f' // Every step is through: this page ends the set-up
  | 'S8' // Done
  | 'S8p' // Set up, and the printer waits for the first press of its knob
  | 'S9' // Another device, or the printer's screen, is at it
  | 'S9w' // The printer has not let this page set it up (state.ts SetupGate)
  | 'S10' // Set up already

/**
 * A join has finished when the printer has an address or an error. Not
 * `status == done`: in a picker market the step stays pending until the
 * region is confirmed.
 */
export const joinFinished = (state: SetupState): boolean => {
  const network = state.steps.network
  return network.addresses.length > 0 || network.error !== null
}

/** Rule 5: the result of a join this tab started, until the owner moves on. */
const ownJoinResult = (state: SetupState, local: SetupLocal): boolean =>
  local.joinRev !== null && state.rev > local.joinRev && !state.op && joinFinished(state)

const joining = (state: SetupState) =>
  state.op?.kind === 'region_apply' || state.op?.kind === 'join'

/** Whether this page is the one that sets the printer up. */
export const holdsSetup = (state: SetupState | null, local: SetupLocal): boolean => {
  const driver = state?.driver
  if (!driver || driver.kind === 'panel') return false
  // A printer that took this page in before it knew its id gives none back: then the claim it said yes to counts.
  return driver.client_id === local.clientId || (!driver.client_id && local.claimed)
}

export const screenFor = (state: SetupState | null, local: SetupLocal, gate: SetupGate | null = null): ScreenId => {
  // 1. Nothing heard from the printer yet.
  if (!state) return 'S0'

  // 1b. `pending`, `unknown` or a phase from the future: not decided yet, so
  // show Connecting rather than a screen picked from a cursor (KAN-1504).
  if (typeof state.state === 'string' && !isSettledPhase(state.state)) return 'S0'

  // 2. Setup is complete.
  if (state.state === 'complete') {
    // Until its knob was pressed once, a printer that is set up opens for nobody.
    if (state.needs_press && !local.changingWifi) return 'S8p'
    if (local.droveSetup) return 'S8'
    if (local.changingWifi) {
      if (joining(state)) return 'S4'
      return ownJoinResult(state, local) ? 'S4r' : 'S3'
    }
    return 'S10'
  }

  // 3. A long operation is running.
  if (joining(state)) return 'S4'
  if (state.op?.kind === 'update_install') return 'S5u'

  // 4. The panel is in charge, and it is not this page.
  const driver = state.driver
  if (driver?.kind === 'panel' && !driver.lapsed && driver.client_id !== local.clientId) return 'S9'
  // Or another device. A printer from before `app_setup` lets the latest page take over instead.
  if (driver && !driver.lapsed && state.capabilities?.app_setup && !holdsSetup(state, local)) return 'S9'

  // 5. This tab's join result. In locked and none markets, or when the
  // declared country already matches, the cursor moves on straight after
  // the join, so the result would otherwise never show.
  if (ownJoinResult(state, local)) return 'S4r'

  // 6. This page has not claimed the driver yet, or was not let.
  if (!holdsSetup(state, local)) return gate ? 'S9w' : 'S1'

  // 7. By cursor.
  switch (state.cursor) {
    // The language goes with the first thing the person sets, so the way on is the Wi-Fi.
    case 'language':
      return local.droveSetup ? 'S3' : 'S1'
    case 'network': {
      // Joined, and the region line still waits for Confirm or Change. Every
      // phone tab shows it, not only the one that joined.
      const network = state.steps.network
      return network.addresses.length > 0 && !network.region_confirmed ? 'S4r' : 'S3'
    }
    case 'name':
    case 'update':
    case 'remote': {
      const remote = state.steps.remote
      return remote.mode === 'cloud' && remote.status === 'pending' ? 'S6' : 'S5'
    }
    case 'ready':
      return 'S7'
    // The steps are through, but the printer stays in set-up until somebody ends it.
    case 'finish':
      return state.capabilities?.app_setup ? 'S7f' : 'S8'
  }
}

/** "n of N": the cursor's place among the steps that are not hidden (05 §3). */
export const progressFor = (state: SetupState): { n: number, total: number } => {
  const visible = STEP_ORDER.filter(step => state.steps[step].status !== 'hidden')
  if (state.cursor === 'finish') return { n: visible.length, total: visible.length }
  // Visible steps up to and including the cursor, so a cursor on a step that
  // has just been hidden still counts from where it is.
  const upTo = STEP_ORDER.slice(0, STEP_ORDER.indexOf(state.cursor) + 1)
  const n = upTo.filter(step => visible.includes(step)).length
  return { n: Math.max(n, 1), total: visible.length }
}
