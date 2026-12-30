import { Component, Mixins } from 'vue-property-decorator'
import StateMixin from './state'
import { printerAtWork } from '@/services/updates/after-print'
import { sendScript } from '@/services/print-start/send-script'
import { typedIsStop, typedStartsPrint } from '@/services/print-start/typed'
import { inspectTypedGcode, RECOVERY_COMMANDS } from '@/services/console/typed-gcode'
import { cloudState } from '@/services/muon-cloud/state'
import { printerIdentity } from '@/services/printer-identity'
import { printerNameParts } from '@/util/printer-name'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { CHECKING_RIGHTS, checkingRightsFor, grantedRoleFor } from '@/services/muon-ble/granted-role'
import { remoteRouteLabel } from '@/services/muon-ble/link'
import { notOpenYet, pageWaitsFor } from '@/router/printerSlugSource'
import { recoveryState, updateUnderWay } from '@/services/recovery/state'

/** Shared check for whether this client may send printer control commands (used by TypedCommandsMixin and auto-recovery). */
export function commandControlAvailableFor (store: { state: { config?: { apiUrl?: string } }; getters: Record<string, any> }): boolean {
  return !pageWaitsFor() && controlAvailable({
    socketConnected: !!store.getters['socket/getConnectionState'],
    apiConnected: !!store.getters['socket/getApiConnected'],
    authenticated: !!store.getters['auth/getAuthenticated']
  }, store.state.config?.apiUrl)
}

type ControlFlags = { socketConnected: boolean; apiConnected: boolean; authenticated: boolean }

/** For commands. The emergency stop has no such check: it is open to every role, on every route, connected or not. */
function controlAvailable (flags: ControlFlags, apiUrl?: string): boolean {
  if (!flags.socketConnected || !flags.apiConnected || !flags.authenticated) return false
  const remote = isManagedApiUrl(apiUrl)
  if (remote !== printerTransportBinding.remote) return false
  if (!remote) return true // Existing LAN authentication; Moonraker remains the authority.
  const held = cloudState.printers.find(p => p.id === cloudState.activePrinterId)
  if (held) return held.role === 'operator'
  // No account holds it: an Open printer's Operator guest over Bluetooth (D-166, KAN-4309). Never over the relay.
  const id = cloudState.activePrinterId
  return !!id && remoteRouteLabel(id) === 'Via Bluetooth' && grantedRoleFor(id) === 'operator'
}

/**
 * True while the open printer has not said yet whether this person may control it (KAN-12957): connected over
 * Bluetooth, held by no account of theirs, and the answer is still being asked for. Not a no.
 */
function rightsPending (flags: ControlFlags, apiUrl?: string): boolean {
  const id = cloudState.activePrinterId
  return !!id && flags.socketConnected && isManagedApiUrl(apiUrl) &&
    !cloudState.printers.some(p => p.id === id) && !grantedRoleFor(id) && checkingRightsFor(id)
}

export const NO_CONTROL = 'Connect to a printer you can control first.'

export const KLIPPER_NOT_RUNNING = 'Klipper isn\'t running. Restart it under System, with "Restart Klipper service".'

/** Typed entry points share this preflight/send path; panel-generated G-code stays in StateMixin. */
@Component
export default class TypedCommandsMixin extends Mixins(StateMixin) {
  commandRefusal = ''

  get commandTarget (): string {
    return JSON.stringify([
      // Not the address: a Bluetooth reconnect of the same printer rewrites it (KAN-7617).
      printerIdentity(this.$store, cloudState.activePrinterId),
      this.$route?.params?.printer ?? null,
      cloudState.account?.id ?? null
    ])
  }

  /** The page's printer, by name, while another one is still the open one. */
  get waitingFor (): string | null {
    return pageWaitsFor(this.$route)
  }

  get commandControlAvailable (): boolean {
    return !this.waitingFor && controlAvailable({
      socketConnected: !!this.socketConnected,
      apiConnected: !!this.apiConnected,
      authenticated: !!this.authenticated
    }, this.$store.state.config?.apiUrl)
  }

  /** Why nothing can be sent here, for a page with no `commandControlAvailable`: not known yet is not a no. */
  get noControlReason (): string {
    if (this.waitingFor) return notOpenYet(this.waitingFor)
    return rightsPending({
      socketConnected: !!this.socketConnected,
      apiConnected: !!this.apiConnected,
      authenticated: !!this.authenticated
    }, this.$store.state.config?.apiUrl)
      ? CHECKING_RIGHTS
      : NO_CONTROL
  }

  /**
   * Klipper has shut down or stopped with an error. It stops reporting then, so the
   * print state it last sent (printing, busy) is stale and must not block recovery (KAN-2040).
   */
  get klippyHalted (): boolean {
    return !!this.klippyConnected && ['shutdown', 'error'].includes((this.klippyState ?? '').toLowerCase())
  }

  get haltedRefusal (): string {
    const how = (this.klippyState ?? '').toLowerCase() === 'error' ? 'stopped with an error' : 'shut down'
    return `Not sent. Klipper has ${how}. Only ${RECOVERY_COMMANDS.slice(0, -1).join(', ')} and ${RECOVERY_COMMANDS[RECOVERY_COMMANDS.length - 1]} work until it restarts.`
  }

  /**
   * Moonraker has said Klipper is disconnected, this person may go to System, and neither the automatic recovery nor an
   * update is at it. The defaults after a load or a reconnect (not connected, no state) are not Moonraker saying so (KAN-15025).
   */
  get klipperNotRunning (): boolean {
    return this.commandControlAvailable && this.klippyConnected === false &&
      (this.klippyState ?? '').toLowerCase() === 'disconnected' &&
      recoveryState.phase !== 'waiting' && recoveryState.phase !== 'restarting' && !updateUnderWay(this.$store)
  }

  /** Where `busyRefusal` refuses a Klipper restart, and only there: other words when Klipper is not running. */
  get restartRefusal (): string {
    const refusal = this.busyRefusal
    return refusal && this.klipperNotRunning ? KLIPPER_NOT_RUNNING : refusal
  }

  /** Why nothing may restart now, the printer's host included. */
  get busyRefusal (): string {
    if (!this.commandControlAvailable) return `Not sent. ${this.noControlReason}`
    if (this.klippyHalted) return ''
    // The rule updates use: running a script with no print does not always show as busy (after a cancelled print).
    const printer = this.$store?.state?.printer?.printer
    if (this.printerBusy || printerAtWork(this.printerState, printer?.print_stats?.state ?? '', printer?.idle_timeout?.state ?? '')) return 'Not sent. Wait until the printer has finished and is no longer paused or busy.'
    // A known Klipper error/shutdown can be recovered even before print status loads.
    if (this.printerState === 'loading' && !['error', 'shutdown'].includes(this.klippyState.toLowerCase())) return 'Not sent. Wait for the printer status before restarting.'
    return ''
  }

  async confirmCommandRestart (kind: 'restart' | 'save' = 'restart'): Promise<boolean> {
    this.commandRefusal = this.restartRefusal
    if (this.commandRefusal) return false
    const target = this.commandTarget
    const name = printerNameParts(this.$store?.getters?.['config/getDisplayName'] || 'the printer').name
    const ok = await this.$confirm(kind === 'save' ? 'Saving keeps the new results in printer.cfg. Klipper restarts to use them. The printer must be idle.' : 'Klipper reloads its settings. The printer must be idle before it can restart.', {
      title: kind === 'save' ? 'Save the results?' : `Restart Klipper on ${name}?`, buttonTrueText: kind === 'save' ? 'Save and restart Klipper' : 'Restart', buttonFalseText: 'Keep running', danger: true
    })
    if (!ok) return false
    this.commandRefusal = target !== this.commandTarget ? 'Not sent. The selected printer or account changed. Try again.' : this.restartRefusal
    return !this.commandRefusal
  }

  async sendTypedGcode (gcode: string): Promise<boolean> {
    this.commandRefusal = ''
    // A typed M112 is an emergency stop, so none of the checks below apply to it: they are about commands (KAN-12607).
    if (typedIsStop(gcode)) {
      sendScript({ store: this.$store, echo: line => this.addConsoleEntry(line), said: words => { this.commandRefusal = words } }, gcode, undefined)
      return true
    }
    if (!gcode.trim()) return false
    if (!this.commandControlAvailable) {
      this.commandRefusal = `Not sent. ${this.noControlReason}`
      return false
    }
    const batch = inspectTypedGcode(gcode, this.$store.state.printer.printer.configfile)
    this.commandRefusal = batch.refusal ?? ''
    if (this.commandRefusal) return false
    if (batch.savesConfig && (!this.klippyConnected || !this.klippyReady)) {
      this.commandRefusal = 'Not sent. Klipper must be running to save settings.'
      return false
    }
    if (!this.klippyConnected && !(batch.restarts && batch.onlyRestarts)) {
      this.commandRefusal = 'Not sent. Klipper is not connected.'
      return false
    }
    if (this.klippyHalted && !batch.onlyRecovery) {
      this.commandRefusal = this.haltedRefusal
      return false
    }
    if (batch.restarts && !await this.confirmCommandRestart()) return false
    if (batch.savesConfig && (!this.klippyConnected || !this.klippyReady)) {
      this.commandRefusal = 'Not sent. Klipper must be running to save settings.'
      return false
    }
    if (!this.klippyConnected && !batch.onlyRestarts) {
      this.commandRefusal = 'Not sent. Klipper is not connected.'
      return false
    }
    if (this.klippyHalted && !batch.onlyRecovery) {
      this.commandRefusal = this.haltedRefusal
      return false
    }
    // Re-read config after a confirmation as well as connection, identity and busy state.
    this.commandRefusal = inspectTypedGcode(gcode, this.$store.state.printer.printer.configfile).refusal ?? ''
    if (this.commandRefusal) return false
    if (typedStartsPrint(gcode)) {
      const target = this.commandTarget
      return sendScript({
        store: this.$store,
        echo: line => this.addConsoleEntry(line),
        still: () => target === this.commandTarget && this.commandControlAvailable
      }, gcode).sent
    }
    this.sendGcode(gcode)
    return true
  }
}
