import { liveHeater, type HeaterHistory } from '@/services/heater'
import { presenceClock } from '@/services/muon-cloud/local-presence'
import { Component, Mixins, Watch } from 'vue-property-decorator'
import PrinterEntriesMixin from '@/mixins/printer-entries'
import { cloudState } from '@/services/muon-cloud/state'
import { activationState } from '@/services/muon-cloud/activate'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { networkState } from '@/services/connection/network'
import { bluetoothCarrying, wantsBluetoothFor } from '@/services/muon-ble/link'
import { loadedRecord } from '@/services/muon-cloud/status'
import { foreignEntries, type Directory, type DirectoryEntry } from '@/services/muon-cloud/directory'
import {
  printersPage,
  RouteLabelHold,
  ConnectingWatch,
  type PrintersPage,
  type PrinterTile,
  type TileJob,
  type TileTemps
} from '@/services/printers-page/model'
import { Places, watchPresses } from '@/services/printers-page/places'
import type { TimeEstimates } from '@/store/printer/types'
import { liveForeign } from '@/services/foreign-printers/live'
import { blocksForeignHttp } from '@/util/browser-family'
import { pageBlocksPrinter } from '@/util/page-blocks-printer'
import { PRODUCT_FULL } from '@/services/suite/product-name'

/** Outside reactive data: it is written while the page model is computed. */
const routeHold = new RouteLabelHold()
const connectingWatch = new ConnectingWatch()
/** Each page of printers with the order it shows. Outside reactive data too. */
const places = new WeakMap<object, Places>()
type End = () => void
const pressesOf = new WeakMap<object, End>()
function placesOf (page: object): Places {
  const known = places.get(page) ?? new Places()
  places.set(page, known)
  return known
}

/**
 * Shared composition of the Printers page model (`printersPage(...)`), live
 * active job, mixed-content notice, and `<printer-tile-grid>` action/status
 * helpers. Used by both `Printers.vue` and `PrintToPrintersDialog.vue` so the
 * slicer's picker shows the exact same printers, states, sharing lines,
 * Bluetooth actions and access actions as the Printers page.
 */
@Component
export default class PrintersPageMixin extends Mixins(PrinterEntriesMixin) {
  readonly mixedContentNote = `Firefox and Safari block this page (https) from talking to a printer on plain http — that's mixed content. Chrome can reach printers on your network: open ${PRODUCT_FULL} in Chrome.`

  private readonly heaterHistory = new Map<string, HeaterHistory>()

  /** The print on the printer Fluidd is on now, from its own socket. */
  get activeJob (): TileJob | null {
    if (!this.printerPrinting && !this.printerPaused) return null
    const printer = this.$store.state.printer.printer
    const estimates = this.$store.getters['printer/getTimeEstimates'] as TimeEstimates
    const left = (estimates.eta - Date.now()) / 1000
    return {
      file: printer.print_stats?.filename || null,
      progress: Math.floor((this.$store.getters['printer/getPrintProgress'] as number) * 100),
      secondsLeft: left > 0 ? left : null,
      layer: (this.$store.getters['printer/getPrintLayer'] as number) || null,
      layers: (this.$store.getters['printer/getPrintLayers'] as number) || null,
      nozzle: Number.isFinite(printer.extruder?.temperature) ? Math.round(printer.extruder.temperature) : null,
      bed: Number.isFinite(printer.heater_bed?.temperature) ? Math.round(printer.heater_bed.temperature) : null,
      nozzleTarget: typeof printer.extruder?.target === 'number' ? printer.extruder.target : null,
      bedTarget: typeof printer.heater_bed?.target === 'number' ? printer.heater_bed.target : null,
      material: loadedRecord(printer.save_variables?.variables) ?? null
    }
  }

  /** Heater temperatures of the printer Fluidd is on now, even while idle. */
  get activeTemps (): TileTemps | null {
    const printer = this.$store.state.printer.printer
    if (!printer.extruder && !printer.heater_bed) return null
    return {
      readings: { nozzle: liveHeater(this.$store, 'extruder'), bed: liveHeater(this.$store, 'heater_bed') },
      nozzle: printer.extruder?.temperature ?? null,
      bed: printer.heater_bed?.temperature ?? null,
      nozzleTarget: printer.extruder?.target ?? null,
      bedTarget: printer.heater_bed?.target ?? null
    }
  }

  /** Bumped when a "Connecting" tile runs out, so the page is computed again (KAN-9445). */
  connectingTick = 0
  connectingTimer: number | null = null

  /** Another account, or none: every tile starts its "Connecting" limit afresh. */
  @Watch('account')
  onAccountChanged () {
    this.heaterHistory.clear()
    connectingWatch.reset()
    this.connectingTick++
  }

  /**
   * A page that mounts starts every "Connecting" limit afresh, and one that
   * unmounts leaves none behind: the account watch only runs while mounted, so a
   * sign-out or a switch made away from the page must not leave an old clock
   * that reads "Not reachable" at once on return (KAN-9445 review). Restarting
   * the clock is the safe direction: at worst a tile waits 20 s again.
   */
  created () {
    connectingWatch.reset()
    pressesOf.set(this, watchPresses())
  }

  beforeDestroy () {
    pressesOf.get(this)?.()
    if (this.connectingTimer !== null) window.clearTimeout(this.connectingTimer)
    connectingWatch.reset()
  }

  get page (): PrintersPage {
    // Read so a bump of the tick computes the page again.
    // eslint-disable-next-line no-void
    void this.connectingTick
    const directory: Directory = {
      ...this.directory,
      foreign: foreignEntries(liveForeign.records.map(r => ({ record: r, status: liveForeign.status[r.id] ?? null })))
    }
    const page = printersPage({
      directory,
      groups: this.account && !this.deletionPending ? cloudState.layout.groups : [],
      status: cloudState.status,
      activeJob: this.activeJob,
      activePaused: this.socketConnected && this.printerPaused,
      activeTemps: this.activeTemps,
      heaterHistory: this.heaterHistory,
      words: this,
      now: presenceClock(),
      signedIn: !!this.account,
      routeHold,
      connecting: connectingWatch,
      lastContact: discoveryState.lastContact,
      unread: discoveryState.unread,
      online: networkState.online
    })
    // One timer for the soonest tile to run out, not one per tile.
    const due = connectingWatch.nextDue(Date.now())
    if (this.connectingTimer !== null) window.clearTimeout(this.connectingTimer)
    this.connectingTimer = due === null ? null : window.setTimeout(() => { this.connectingTick++ }, due + 50)
    return placesOf(this).of(page, ((this as { statusFilter?: string }).statusFilter ?? 'all') !== 'all')
  }

  get mixedContentBlocked (): boolean {
    return blocksForeignHttp() && this.page.other.some(tile => pageBlocksPrinter(`http://${tile.entry.host}`))
  }

  foundActionsFor (tile: PrinterTile) {
    return this.foundActions(tile.entry)
  }

  offlineActionsFor (tile: PrinterTile) {
    return this.actionsFor(tile.entry)
  }

  onFoundAction (e: DirectoryEntry, id: string) {
    if (id === 'set-up') return this.openFoundEntry(e, e.row?.checkFirst)
    if (id === 'nearby-info') return this.openFoundEntry(e)
    return this.onAction(e, id)
  }

  onFoundRow (tile: PrinterTile, id: string) {
    return this.onFoundAction(tile.entry, id)
  }

  connectSteps (tile: PrinterTile): string | null {
    const id = tile.entry.endpointId ?? tile.entry.nearby?.endpointId ?? ''
    if (!id || !wantsBluetoothFor(id)) return null
    const at = bluetoothCarrying(id) ? 2 : activationState.switching === id ? 1 : 0
    const names = [`Finding ${tile.name}`, 'Connecting', 'Opening']
    return names.map((n, i) => i === at ? `[${n}]` : n).join(' > ')
  }

  onFoundCancel (tile: PrinterTile) {
    this.cancelOpen(tile.entry)
  }

  onOfflineRow (tile: PrinterTile, id: string) {
    return this.onAction(tile.entry, id)
  }
}
