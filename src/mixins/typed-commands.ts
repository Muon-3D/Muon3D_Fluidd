import { Component, Mixins } from 'vue-property-decorator'
import StateMixin from './state'
import { SocketActions } from '@/api/socketActions'
import { inspectTypedGcode, RECOVERY_COMMANDS } from '@/services/console/typed-gcode'
import { cloudState } from '@/services/muon-cloud/state'
import { printerIdentity } from '@/services/printer-identity'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { grantedRoleFor } from '@/services/muon-ble/granted-role'
import { remoteRouteLabel } from '@/services/muon-ble/link'

/** Shared check for whether this client may send printer control commands (used by TypedCommandsMixin and auto-recovery). */
export function commandControlAvailableFor (store: { state: { config?: { apiUrl?: string } }; getters: Record<string, any> }): boolean {
  return controlAvailable({
    socketConnected: !!store.getters['socket/getConnectionState'],
    apiConnected: !!store.getters['socket/getApiConnected'],
    authenticated: !!store.getters['auth/getAuthenticated']
  }, store.state.config?.apiUrl)
}

/** Same check as `estopControlAvailable`, for code outside a component. */
export function estopAvailableFor (store: { state: { config?: { apiUrl?: string } }; getters: Record<string, any> }): boolean {
  return stopAvailable({
    socketConnected: !!store.getters['socket/getConnectionState'],
    apiConnected: !!store.getters['socket/getApiConnected'],
    authenticated: !!store.getters['auth/getAuthenticated']
  }, store.state.config?.apiUrl)
}

type ControlFlags = { socketConnected: boolean; apiConnected: boolean; authenticated: boolean }

/**
 * Emergency stop is open to anyone with access to the printer (Owner, Viewer, Operator, Support, Open-printer guest),
 * on every route (KAN-12440). Only the connection itself is checked here, never the role or the route.
 */
function stopAvailable (flags: ControlFlags, apiUrl?: string): boolean {
  if (!flags.socketConnected || !flags.apiConnected || !flags.authenticated) return false
  return isManagedApiUrl(apiUrl) === printerTransportBinding.remote
}

function controlAvailable (flags: ControlFlags, apiUrl?: string): boolean {
  if (!stopAvailable(flags, apiUrl)) return false
  const remote = isManagedApiUrl(apiUrl)
  if (!remote) return true // Existing LAN authentication; Moonraker remains the authority.
  const held = cloudState.printers.find(p => p.id === cloudState.activePrinterId)
  if (held) return held.role === 'operator'
  // No account holds it: an Open printer's Operator guest over Bluetooth (D-166, KAN-4309). Never over the relay.
  const id = cloudState.activePrinterId
  return !!id && remoteRouteLabel(id) === 'Via Bluetooth' && grantedRoleFor(id) === 'operator'
}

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

  /** Connected and signed in to the printer on a matching route: the role does not matter for Emergency stop. */
  get estopControlAvailable (): boolean {
    return stopAvailable({
      socketConnected: !!this.socketConnected,
      apiConnected: !!this.apiConnected,
      authenticated: !!this.authenticated
    }, this.$store.state.config?.apiUrl)
  }

  get commandControlAvailable (): boolean {
    return controlAvailable({
      socketConnected: !!this.socketConnected,
      apiConnected: !!this.apiConnected,
      authenticated: !!this.authenticated
    }, this.$store.state.config?.apiUrl)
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

  get restartRefusal (): string {
    if (!this.commandControlAvailable) return 'Not sent. Connect to a printer you can control first.'
    if (this.klippyHalted) return ''
    if (this.printerBusy) return 'Not sent. Wait until the printer has finished and is no longer paused or busy.'
    // A known Klipper error/shutdown can be recovered even before print status loads.
    if (this.printerState === 'loading' && !['error', 'shutdown'].includes(this.klippyState.toLowerCase())) return 'Not sent. Wait for the printer status before restarting.'
    return ''
  }

  async confirmCommandRestart (kind: 'restart' | 'save' = 'restart'): Promise<boolean> {
    this.commandRefusal = this.restartRefusal
    if (this.commandRefusal) return false
    const target = this.commandTarget
    const ok = await this.$confirm(kind === 'save' ? 'Saving keeps the new results in printer.cfg. Klipper restarts to use them. The printer must be idle.' : 'Klipper reloads its settings. The printer must be idle before it can restart.', {
      title: kind === 'save' ? 'Save the results?' : 'Restart Klipper?', buttonTrueText: kind === 'save' ? 'Save and restart Klipper' : 'Restart', buttonFalseText: 'Keep running', danger: true
    })
    if (!ok) return false
    this.commandRefusal = target !== this.commandTarget ? 'Not sent. The selected printer or account changed. Try again.' : this.restartRefusal
    return !this.commandRefusal
  }

  async sendTypedGcode (gcode: string): Promise<boolean> {
    this.commandRefusal = ''
    if (!gcode.trim()) return false
    if (!this.commandControlAvailable) {
      this.commandRefusal = 'Not sent. Connect to a printer you can control first.'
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
    if (gcode.toLowerCase() === 'm112') SocketActions.printerEmergencyStop()
    this.sendGcode(gcode)
    return true
  }
}
