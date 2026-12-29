import { watch } from 'vue'
import type StateMixin from '@/mixins/state'
import { EventBus } from '@/eventBus'
import { movementAtStart, PAUSED_MESSAGE, readMovementStatus } from '@/services/print-start/guard'
import { interruptMark } from '@/services/print-start/interrupt'
import { lastPress, needParts, PRESS_KEY } from '@/services/setup-anim/gate'
import { missingFor, type PartsAction } from '@/services/setup-anim/parts'
import { atWork, partsRefusal, paused, pressExpired, reportedParts } from '@/services/setup-anim/readiness'
import type { Expired } from './press'
import { scriptsInFlight } from './safe-move'

export interface MovementClient extends Pick<StateMixin, '$route' | '$store' | 'klippyConnected' | 'klippyReady' | 'printerState'> {
  commandRefusal: string
  readonly commandTarget: string
  readonly commandControlAvailable: boolean
  readonly noControlReason: string
}

export const LATE_MOVE = 'That press took too long. Press again.'
export const CHANGED = 'The printer, page or command changed. Try again.'
export const IN_FLIGHT = 'Wait for the printer to finish the previous move or command.'

export function explain (vm: MovementClient, reason: string): false {
  vm.commandRefusal = reason
  EventBus.$emit(reason, { type: 'warning', timeout: 5000 })
  return false
}

export function commandSession (vm: MovementClient) {
  return JSON.stringify([vm.commandTarget, vm.$route?.fullPath, vm.$store.state.config?.apiUrl,
    vm.$store.state.socket?.connectionId, vm.$store.state.socket?.open, vm.commandControlAvailable,
    vm.klippyReady, vm.klippyConnected, (vm as unknown as { _isDestroyed?: boolean })._isDestroyed])
}

function busyReason (status: unknown, state?: string, own?: boolean): string {
  if (!atWork(status, state, own)) return ''
  if (paused(status, state)) return 'A print is paused. Resume or cancel it before moving.'
  if (state === 'loading') return 'Wait for the printer to report its status.'
  if (state === 'printing' || (status as { print_stats?: { state?: string } })?.print_stats?.state === 'printing') {
    return 'A print is running. Wait until it finishes before moving.'
  }
  return 'The printer is busy. Wait until it finishes before moving.'
}

interface MoveOptions {
  label?: string
  uncertain?: boolean
  expired?: Expired
  own?: () => boolean
  ownScripts?: () => number
  /** Recheck caller-specific gates immediately before sending. */
  refusal?: () => string
  refuse?: (reason: string) => false
}

const checking = new WeakSet<object>()
type Sent = boolean | Promise<boolean>
type Send = (expired: Expired, startRefusal?: () => string) => Sent | void

/**
 * A question can wait for a person. Only the new answer press can send, and
 * the read and send share that press's three seconds. Never queue a replay.
 */
export function runMovement (vm: MovementClient, action: PartsAction, send: Send, options: MoveOptions = {}): Sent {
  const status = () => vm.$store.state.printer?.printer
  const session = commandSession(vm)
  const required = reportedParts(status(), action)
  const withStart = action === 'print_home' || action === 'print_xy'
  const mark = interruptMark()
  const refuse = options.refuse ?? (why => explain(vm, why))
  const allowed = () => {
    if (commandSession(vm) !== session) return CHANGED
    if (!vm.commandControlAvailable) return vm.noControlReason
    if (!vm.klippyReady || !vm.klippyConnected || vm.$store.state.socket?.open === false) return 'Wait for the printer to connect and be ready.'
    return busyReason(status(), vm.printerState, options.own?.())
  }
  const current = () => allowed() || partsRefusal(status(), action, required) || options.refusal?.() || ''
  const check = (expired: Expired) => {
    if (mark !== interruptMark()) return false
    const reason = current()
    if (reason || expired()) return refuse(reason || LATE_MOVE)
    // No list for this action on this printer. Keep the live, synchronous send.
    if (!required.length && !withStart) return send(expired) ?? true
    if (checking.has(vm.$store)) return refuse(IN_FLIGHT)
    return read(expired)
  }
  const read = async (expired: Expired): Promise<boolean> => {
    const other = lastPress()
    let changed = ''
    const invalidate = () => { changed = CHANGED }
    const storage = (e: StorageEvent) => { if (e.key === PRESS_KEY) invalidate() }
    // An edge matters even if the connection or part comes back in this tick.
    const unwatch = watch(current, reason => { if (reason) changed = reason }, { flush: 'sync' })
    window.addEventListener('pagehide', invalidate)
    window.addEventListener('storage', storage)
    checking.add(vm.$store)
    try {
      const validate = (fresh: unknown) => {
        if (!fresh) return "Control couldn't check the fitted parts. Try again."
        return changed || (other !== lastPress() ? CHANGED : '') || current() ||
          busyReason(fresh, undefined, options.own?.()) || partsRefusal(fresh, action, required) ||
          (scriptsInFlight.count > (options.ownScripts?.() ?? 0) ? IN_FLIGHT : '') ||
          (expired() ? LATE_MOVE : '')
      }
      if (withStart) {
        const key = vm.$store.state.config?.apiUrl ?? ''
        // Stay subscribed to changes until the printer and queue both answer.
        // M24 alone can resume on a pause. A move in the same script cannot.
        return await send(expired, () => {
          const fresh = movementAtStart(key)
          return fresh === undefined ? PAUSED_MESSAGE : validate(fresh)
        }) ?? true
      }
      const fresh = await readMovementStatus().catch(() => null)
      if (mark !== interruptMark()) return false
      const reason = validate(fresh)
      if (reason) return refuse(reason)
      return send(expired) ?? true
    } finally {
      checking.delete(vm.$store)
      unwatch()
      window.removeEventListener('pagehide', invalidate)
      window.removeEventListener('storage', storage)
    }
  }

  const expired = options.expired ?? pressExpired()
  const reason = allowed()
  if (reason || expired()) return refuse(reason || LATE_MOVE)
  if (!missingFor(status(), action).length) return check(expired)
  return new Promise<boolean>(resolve => {
    needParts(status(), action, late => resolve(check(late)), options.label, reason => {
      resolve(mark === interruptMark() && (reason || options.refuse) ? refuse(reason || 'The move was not confirmed.') : false)
    }, options.uncertain)
  })
}
