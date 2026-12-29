import type StateMixin from '@/mixins/state'
import { inspectTypedGcode } from '@/services/console/typed-gcode'
import { macroTitle } from '@/services/macros/arrange'
import { commandReader } from '@/services/macros/moves'
import { CHECKING_RIGHTS } from '@/services/muon-ble/granted-role'
import { interruptMark, notePrintInterrupted } from '@/services/print-start/interrupt'
import { sendScript } from '@/services/print-start/send-script'
import { typedStartsPrint } from '@/services/print-start/typed'
import { needParts } from '@/services/setup-anim/gate'
import { missingFor } from '@/services/setup-anim/parts'
import { atWork, paused } from '@/services/setup-anim/readiness'
import { CHANGED, commandSession, explain, LATE_MOVE, type MovementClient, runMovement } from './movement'
import { pressFor, type Expired } from './press'

interface CommandClient extends MovementClient, Pick<StateMixin, 'addConsoleEntry' | 'sendGcode'> {
  readonly klippyHalted: boolean
  readonly haltedRefusal: string
  confirmCommandRestart: () => Promise<boolean>
}

export interface CommandOptions {
  event?: Event
  getPress?: () => Expired
  current?: () => boolean
  prompt?: string
  label?: string
  send?: (code: string) => void
}

function linesOf (status: unknown, script: string, prompt?: string, checkingRights = false) {
  const read = commandReader(status, checkingRights)
  const lines = script.split('\n').map(line => ({ line, check: read(line) }))
  // A printer may name the macro behind Cancel anything. Never extend that
  // privilege to the other lines of a script on the same button.
  if (prompt && /^cancel\b/i.test(prompt.trim()) && lines.filter(l => l.check).length === 1) {
    const check = lines.find(l => l.check)?.check
    if (check) check.interrupts = check.immediate = true
  }
  return lines
}

export function hasImmediate (status: unknown, script: string, prompt?: string) {
  return linesOf(status, script, prompt, prompt !== undefined).some(l => l.check?.immediate)
}

/** Called only after the existing whole-submission stop path. */
export async function checkedCommand (vm: CommandClient, script: string, options: CommandOptions = {}): Promise<boolean> {
  const prompt = options.prompt !== undefined
  const status = () => vm.$store.state.printer?.printer
  const expired = options.getPress?.() ?? pressFor(options.event)
  const session = commandSession(vm)
  const allowed = vm.commandControlAvailable
  const checking = !allowed && prompt && vm.noControlReason === CHECKING_RIGHTS
  const lines = linesOf(status(), script, options.prompt, checking)
  const urgent = lines.filter(l => l.check?.immediate)
  const rest = lines.filter(l => !l.check?.immediate)
  const refuse = (reason: string) => explain(vm, urgent.length ? 'The rest was not sent. ' + reason : reason)
  const post = options.send ?? (line => vm.sendGcode(line))

  // Each urgent instruction leaves in order, in this tick. A macro is one
  // instruction. Its body is only read, never sent or split by Control.
  if (allowed || checking) {
    const before = interruptMark()
    for (const { line } of urgent) post(line)
    // The transport already counts literal PAUSE and CANCEL_PRINT. It can't
    // see a prompt's Cancel label or look through a printer-defined alias.
    if (before === interruptMark() && urgent.some(l => l.check?.interrupts)) notePrintInterrupted()
    if (urgent.length && !rest.some(l => l.check)) return true
  }
  if (!allowed) {
    if (checking && urgent.length) return refuse(vm.noControlReason)
    vm.commandRefusal = 'Not sent. ' + vm.noControlReason
    return false
  }

  const code = rest.map(l => l.line).join('\n')
  const mark = interruptMark()
  const definition = JSON.stringify(rest.map(l => l.check?.bodies))
  const current = () => {
    if (session !== commandSession(vm) || !vm.commandControlAvailable || options.current?.() === false) return false
    const read = commandReader(status())
    return definition === JSON.stringify(rest.map(l => read(l.line)?.bodies))
  }

  // Keep the console's sensor, recovery and restart checks on the remainder.
  const preflight = () => {
    const batch = inspectTypedGcode(code, status()?.configfile)
    if (batch.refusal) return batch.refusal
    if (batch.savesConfig && (!vm.klippyConnected || !vm.klippyReady)) return 'Not sent. Klipper must be running to save settings.'
    if (!vm.klippyConnected && !batch.onlyRestarts) return 'Not sent. Klipper is not connected.'
    return vm.klippyHalted && !batch.onlyRecovery ? vm.haltedRefusal : ''
  }
  if (!prompt) {
    const reason = preflight()
    if (reason) return refuse(reason)
    if (inspectTypedGcode(code, status()?.configfile).restarts && !await vm.confirmCommandRestart()) {
      return urgent.length ? refuse(vm.commandRefusal || 'Restart was not confirmed.') : false
    }
  }

  const starts = typedStartsPrint(code)
  const moves = rest.flatMap(({ check }) => {
    if (!check?.action || check.action === 'print') return []
    // An active filament change and the printer's own pause workflow belong
    // to Klipper. A separate Home or jog still has to pass the move checks.
    // CHOME is G28 O on the M1. Calling a filament helper from a Home
    // override does not make that Home a filament change.
    const home = /^(?:G28(?:\.1)?|CHOME)$/.test(check.name)
    if (!home && (check.filament || prompt) && paused(status(), vm.printerState)) return []
    return [check]
  })
  if (!starts && rest.some(l => l.check?.action === 'print')) return refuse('Start a print from Jobs.')
  const ready = () => (!prompt && preflight()) || (!current() ? CHANGED : '')
  const send = (late: Expired, startRefusal?: () => string) => {
    if (mark !== interruptMark()) return false
    const reason = ready()
    if (reason) return refuse(reason)
    if (late() && (moves.length || starts)) return refuse(LATE_MOVE)
    if (!starts) {
      post(code)
      return true
    }
    // File starts and M24 still go through the printer and queue checks.
    let held = ''
    const { sent } = sendScript({
      store: vm.$store,
      echo: line => vm.addConsoleEntry(line),
      still: () => {
        held = startRefusal?.() || ready() || (late() ? LATE_MOVE : '')
        return !held && mark === interruptMark()
      }
    }, code)
    return Promise.resolve(sent).then(ok => {
      if (!ok && (held || urgent.length) && mark === interruptMark()) return refuse(held || 'The printer did not confirm the start.')
      return ok
    })
  }

  const move = moves.find(m => m.action === 'home') ?? moves[0]
  let sent: boolean
  if (move?.action) {
    const action = starts ? (move.action === 'home_xy' ? 'print_xy' : 'print_home') : move.action
    sent = await runMovement(vm, action, send, {
      label: starts ? '' : options.label || macroTitle(move.name) || 'app.fitted.move',
      uncertain: moves.some(m => m.uncertain),
      expired,
      refusal: ready,
      refuse
    })
  } else if (starts && !atWork(status(), vm.printerState) && missingFor(status(), 'print').length) {
    if (expired()) return refuse(LATE_MOVE)
    sent = await new Promise<boolean>(resolve => {
      needParts(status(), 'print', late => resolve(send(late)), '', reason => {
        resolve(mark === interruptMark() && (reason || urgent.length) ? refuse(reason || 'The start was not confirmed.') : false)
      })
    })
  } else {
    sent = await send(expired)
  }
  // A separate interrupt retires the wait. Explain a partial send only on
  // the original line, without a toast or replacing the newer action's words.
  if (!sent && urgent.length && mark !== interruptMark() && !vm.commandRefusal && current()) {
    vm.commandRefusal = 'The rest was not sent. A stop, pause or cancellation interrupted it.'
  }
  return sent
}
