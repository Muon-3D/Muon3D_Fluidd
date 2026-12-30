import type { StopFailure, stopState } from '../src/services/control/emergency-stop'

type State = typeof stopState
type Showing = Exclude<State['phase'], 'failed' | 'idle'>
const expected = {
  sending: 'Sending',
  stopped: 'Stopped',
  none: 'Not sent',
  unreachable: 'NOT reached',
  unreached: 'NOT reached',
  taken: 'NOT stopped',
  unconfirmed: 'Not confirmed',
  refused: 'NOT stopped',
  elsewhere: 'NOT stopped',
  unproven: 'Not confirmed',
  denied: 'NOT stopped',
  unsettled: 'Not confirmed',
  withheld: 'Not sent',
  unsent: 'Not sent'
} satisfies Record<Showing | StopFailure, string>

export const noticeCases: [Partial<State>, string][] = [
  ...Object.entries(expected).map(([key, verdict]): [Partial<State>, string] => [
    ['sending', 'stopped', 'none'].includes(key) ? { phase: key as Showing } : { phase: 'failed', why: key as StopFailure },
    verdict
  ]),
  [{ phase: 'sending', noWay: true }, 'NOT reached'],
  [{ phase: 'stopped', silentOther: true }, 'Stopped'],
  [{ phase: 'failed', why: 'unconfirmed', trying: true }, 'Not confirmed'],
  [{ phase: 'failed', why: 'unconfirmed', trying: true, nothingSent: true }, 'Not sent'],
  [{ phase: 'failed', why: 'unconfirmed', noWay: true }, 'NOT reached'],
  [{ phase: 'failed', why: 'unreachable', offline: true }, 'NOT reached'],
  [{ phase: 'failed', why: 'unreachable', savedThere: true }, 'Not confirmed'],
  [{ phase: 'failed', why: 'unconfirmed', savedThere: true, nothingSent: true }, 'NOT stopped'],
  [{ phase: 'failed', why: 'unproven', learnedStopped: 'M2', savedThere: true, nothingSent: true }, 'Not confirmed'],
  [{ phase: 'failed', why: 'elsewhere', newIdentity: true }, 'Not confirmed'],
  [{ phase: 'failed', why: 'elsewhere', newKnown: true }, 'Not confirmed'],
  [{ phase: 'failed', why: 'elsewhere', setUpAfresh: true }, 'Not confirmed'],
  [{ phase: 'failed', why: 'elsewhere', noWay: true }, 'NOT stopped']
]
