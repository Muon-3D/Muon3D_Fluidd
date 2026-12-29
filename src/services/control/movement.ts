import type TypedCommandsMixin from '@/mixins/typed-commands'
import { macroBody, macroMoves, macroParts } from '@/services/macros/moves'
import { macroTitle } from '@/services/macros/arrange'
import { needParts } from '@/services/setup-anim/gate'
import { atWork, partsReady } from '@/services/setup-anim/readiness'
import type { PartsAction } from '@/services/setup-anim/parts'
import { typedIsStop, typedStartsPrint } from '@/services/print-start/typed'

/** One check for a button press and its replay. A stream of hand moves may follow its own move. */
export function holdMovement (vm: TypedCommandsMixin, action: PartsAction, again: () => void, label = '', own = false): boolean {
  const status = vm.$store.state.printer?.printer
  if (!vm.commandControlAvailable || !vm.klippyReady || !vm.klippyConnected || (!own && atWork(status, vm.printerState))) return true
  const replay = () => {
    if (!(vm as unknown as { _isDestroyed?: boolean })._isDestroyed) again()
  }
  return needParts(status, action, replay, label) || !partsReady(status, action)
}

/** Stored buttons can name a macro, contain G-code, or both. Never split a script into separate sends. */
export function holdCommand (vm: TypedCommandsMixin, script: string, again: () => void): boolean {
  if (typedIsStop(script)) return false
  const status = vm.$store.state.printer?.printer
  let action: PartsAction | null = null
  let label = ''
  for (const line of script.split('\n')) {
    const name = line.trim().split(/\s/)[0]
    if (!name || /^[;#]/.test(name)) continue
    const code = macroBody(status, name) || line
    const parts = macroParts(name, code)
    if (parts && (!action || parts === 'print' || (parts === 'home' && action !== 'print'))) {
      action = parts
      label = macroTitle(name)
    }
    if (!parts && macroMoves(name, code) && atWork(status, vm.printerState)) return true
  }
  // File and queue starts have their own checked paths. A stored alias must not start one indirectly.
  if (action === 'print' && !typedStartsPrint(script)) {
    vm.commandRefusal = 'Start a print from Jobs.'
    return true
  }
  return !!action && holdMovement(vm, action, again, label)
}
