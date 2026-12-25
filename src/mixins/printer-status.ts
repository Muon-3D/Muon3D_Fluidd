import { Component, Mixins } from 'vue-property-decorator'
import StateMixin from './state'
import { pageOfRoute } from '@/router/printerPagePaths'
import { printerStatusWord } from '@/util/printer-status-word'
import { startup } from '@/services/startup/heard'
import { openingStands } from '@/services/connection/standing'
import { NOT_CONNECTED } from '@/services/connection/route-label'
import { Globals } from '@/globals'
import { shownPrinterName } from '@/util/printer-name'
import { cloudState } from '@/services/muon-cloud/state'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { hasReachableRoute } from '@/services/muon-cloud/directory'
import { presenceClock } from '@/services/muon-cloud/local-presence'
import { nearbyState } from '@/services/muon-ble/nearby'
import { bluetoothCarrying } from '@/services/muon-ble/link'

export type PrinterStatusTone = 'ok' | 'active' | 'warn' | 'fault' | 'off'

// Page names for the glass style's toolbar and large titles. A route that is
// not listed falls back to its route name.
const pageTitleKeys: Record<string, string> = {
  '/jobs': 'app.general.title.jobs',
  '/preview': 'app.general.title.gcode_preview',
  '/console': 'app.general.title.console',
  '/history': 'app.general.title.history',
  '/timelapse': 'app.general.title.timelapse',
  '/tune': 'app.general.title.tune',
  '/configure': 'app.general.title.configure',
  '/diagnostics': 'app.general.title.diagnostics',
  '/wifi': 'app.general.title.wifi',
  '/system': 'app.general.title.system',
  '/settings': 'app.general.title.settings'
}

@Component
export default class PrinterStatusMixin extends Mixins(StateMixin) {
  get displayName (): string {
    return this.$store.getters['config/getDisplayName'] as string
  }

  get printProgress (): number {
    return Math.floor((this.$store.getters['printer/getPrintProgress'] as number) * 100)
  }

  get statusTone (): PrinterStatusTone {
    if (!this.socketConnected) return this.socketConnecting || this.printerReachable ? 'warn' : 'off'
    if (!this.klippyReady) {
      if (!this.klippyState) return 'off'
      return ['error', 'shutdown'].includes(this.klippyState) ? 'fault' : 'warn'
    }

    switch (this.printerState.toLowerCase()) {
      case 'printing':
        return 'active'
      case 'busy':
      case 'paused':
        return 'warn'
      case 'error':
      case 'cancelled':
        return 'fault'
      default:
        return 'ok'
    }
  }

  /**
   * Whether the printer's own name is known yet. Until the printer has said
   * (its saved name, or its network name), getDisplayName falls back to the
   * product name, which names no printer: the name is drawn as a placeholder
   * instead (KAN-2257).
   */
  get nameKnown (): boolean {
    const name = this.displayName.trim()
    return !!name && name !== Globals.PRODUCT_NAME
  }

  /** Still waiting to hear the name: draw a placeholder for it. */
  get nameWaiting (): boolean {
    return !this.nameKnown && !startup.heard && !openingStands.now
  }

  /**
   * The name to show: the printer's own, as people say it (Boxwood, not
   * muon-boxwood-367a). A printer that never answered is named from its
   * address in Control (/boxwood-367a/ is Boxwood), which came from its name.
   */
  get shownName (): string {
    return shownPrinterName(this.displayName, this.$route?.params?.printer)
  }

  get printerReachable (): boolean {
    const instance = this.$store.getters['config/getCurrentInstance']
    return hasReachableRoute({ endpointId: cloudState.activePrinterId ?? instance?.endpointId, apiUrl: this.$store.state.config.apiUrl }, {
      account: cloudState.printers,
      status: cloudState.status,
      found: discoveryState.found,
      cloudNearby: discoveryState.cloud,
      cloudNearbyAt: discoveryState.cloudAt,
      presenceNow: presenceClock(),
      nearby: nearbyState.printers,
      viaBluetooth: bluetoothCarrying,
      now: nearbyState.now
    })
  }

  get statusText (): string {
    // Before the first answer the printer is being reached, not offline; and
    // an empty Klipper state means not yet reported, not "offline".
    if (!this.socketConnected) {
      if (openingStands.now) return NOT_CONNECTED
      // Reconnecting: a socket that answered before is being re-opened.
      if (this.socketConnecting && startup.heard) return 'Reconnecting…'
      // Connecting: before the first answer, or a reachable printer not yet up.
      return startup.heard && !this.printerReachable ? 'Offline' : 'Connecting…'
    }
    if (!this.klippyReady) return this.klippyState ? `Klipper ${this.klippyState}` : 'Connecting…'

    const state = printerStatusWord(this.printerState)

    return this.printerPrinting ? `${state} · ${this.printProgress}%` : state
  }

  // Home is named by the printer; every other page by its own name.
  get pageTitle (): string {
    const section = `/${pageOfRoute(this.$route).split('/')[1]}`

    if (this.$route.name === 'Overview') return this.displayName

    const key = pageTitleKeys[section]

    return key ? this.$t(key).toString() : (this.$route.name ?? '')
  }

  get pageSubtitle (): string {
    return this.$route.name === 'Overview'
      ? this.statusText
      : `${this.displayName} · ${this.statusText}`
  }
}
