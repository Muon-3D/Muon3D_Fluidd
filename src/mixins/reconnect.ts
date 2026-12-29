import { Component, Mixins } from 'vue-property-decorator'
import StateMixin from './state'
import { appInit } from '@/init'
import { activateCloudPrinter, webTransportReopen } from '@/services/muon-cloud/activate'
import { tryAccountAfterLocalRefusal } from '@/services/muon-cloud/account-fallback'
import { autoRetry, retryAuto } from '@/services/muon-cloud/route-choice'
import { cloudState } from '@/services/muon-cloud/state'
import { remoteRouteLabel } from '@/services/muon-ble/link'
import { isManagedApiUrl, isWebTransportApiUrl } from '@/services/muon-cloud/origin'
import { localSession } from '@/services/muon-cloud/local-session'
import { permissionRefused } from '@/services/managed-transport/refusal'
import { currentOpenGeneration } from '@/services/printer-pages/generation'
import { activeSlug, noteOpenStarted, printerPagesState, retryOverSecureName } from '@/services/printer-pages'
import { discoverPrinters, lookingAgain } from '@/services/muon-cloud/discovery'
import { verifyLocalIdentity } from '@/services/muon-cloud/identity-check'
import { noteAnotherThere } from '@/services/control/connection-proof'
import { connectInPlace } from '@/services/muon-cloud/connect-in-place'
import { wtTargetById } from '@/services/muon-cloud/wt-route'
import { printerName as zonedName } from '@/services/secure-origin'
import { printerNameParts } from '@/util/printer-name'
import { plainAddress } from '@/services/printer-credentials'
import { lnaSupported } from '@/services/muon-cloud/ways-in'

/**
 * Trying the printer again, for the connection's bar and screen: now, when
 * the socket client is waiting out its backoff, or from the start when it
 * has stopped. A cloud printer has no address of its own; its socket comes
 * over Iroh, so it is opened again through the account.
 */
@Component({})
export default class ReconnectMixin extends Mixins(StateMixin) {
  /** Ticks each second, so a countdown moves. */
  now = Date.now()
  tick: number | null = null

  mounted () {
    this.tick = window.setInterval(() => { this.now = Date.now() }, 1000)
  }

  beforeDestroy () {
    if (this.tick !== null) window.clearInterval(this.tick)
  }

  get activeInstance () {
    return this.$store.getters['config/getCurrentInstance'] as { apiUrl: string, name?: string, endpointId?: string } | null
  }

  get viaCloud (): boolean {
    return !!cloudState.activePrinterId && isManagedApiUrl(this.activeInstance?.apiUrl ?? '')
  }

  /** The printer's name as people say it: Boxwood. */
  get printerName (): string {
    const shown = this.$store.getters['config/getDisplayName'] as string | undefined
    const slug = activeSlug()
    return printerNameParts(slug ?? shown ?? 'the printer').name
  }

  /** Where it is being reached: its address on this network, or the account. */
  get address (): string {
    if (this.viaCloud) return remoteRouteLabel(cloudState.activePrinterId)
    // KAN-9628: a WebTransport session has no address to show; it is on this network.
    if (isWebTransportApiUrl(this.activeInstance?.apiUrl)) return 'On this network, encrypted'
    try {
      return new URL(this.activeInstance?.apiUrl ?? '').host
    } catch {
      return ''
    }
  }

  /** Whether the socket client is waiting out its backoff before the next try. */
  get retryPending (): boolean {
    // Read the store (and the clock) so this recomputes as they change.
    return this.$store.state.socket.connecting && this.now > 0 && !!this.$socket?.retryPending
  }

  /** Milliseconds until the next try, or null when none is waiting. */
  get retryInMs (): number | null {
    const at = this.retryPending ? this.$socket?.nextRetryAt : null
    return at ? Math.max(0, at - this.now) : null
  }

  async tryNow () {
    retryAuto(this.viaCloud ? cloudState.activePrinterId : this.activeInstance?.endpointId ?? autoRetry.current?.id)
    // The same printer again: a stop still holds the address to what was there before.
    noteOpenStarted(true)
    // KAN-9478: a saved printer held at an old http address on the https page: its nearby secure name first.
    // Stop on success, refusal or an intervening open or removal. Falling
    // through would bump the open generation and reconnect a printer the person has left.
    if (await retryOverSecureName(this.activeInstance as never)) return
    // It was looked for everywhere it is known to be, and its answer was held to its id. Its old address may be another
    // printer's by now, so it is never dialled again without that (KAN-12442). A waiting socket asks for itself.
    if (this.activeInstance?.endpointId && plainAddress(this.activeInstance.apiUrl) && lnaSupported()) return
    if (this.$socket?.retryPending) this.$socket.retryNow()
    else this.reconnect()
  }

  async reconnect () {
    const generation = noteOpenStarted(true)
    const printerId = cloudState.activePrinterId
    if (printerId && this.viaCloud) {
      const apiUrl = this.activeInstance?.apiUrl
      await activateCloudPrinter(printerId).catch(error => {
        if (apiUrl && generation === currentOpenGeneration() && permissionRefused(error)) {
          localSession.refused = { apiUrl, printerId }
        }
      })
      return
    }
    // KAN-9628: a printer open over WebTransport has no address to dial: open its session again.
    const again = webTransportReopen()
    if (again) {
      await again().catch(() => {})
      return
    }
    // Its secure name may be hidden on this network by now, or it has none: the shared open, which dials the way
    // without the name beside it.
    const live: string = this.$store.state.config.apiUrl ?? ''
    const zoned = /^https:/i.test(live) ? zonedName(live.slice('https://'.length).replace(/\/+$/, '')) : null
    const lanId = isWebTransportApiUrl(live)
      ? localSession.instance?.endpointId
      : zoned ? (this.activeInstance as { endpointId?: string | null } | undefined)?.endpointId : null
    if (lanId && wtTargetById(lanId)) {
      const result = await connectInPlace({ name: zoned, label: this.printerName, printerId: lanId, headStart: true, isCurrent: () => generation === currentOpenGeneration() })
        .catch(() => null)
      if (result?.ok) return
      if (generation !== currentOpenGeneration()) return
    }
    // The WebTransport placeholder is no address: there is nothing else to load.
    if (isWebTransportApiUrl(live)) return
    // On a printer's own http page the other printers' addresses go stale too: who is there is asked first (KAN-12442).
    if (this.activeInstance?.endpointId) {
      const who = await verifyLocalIdentity(this.activeInstance.apiUrl, [this.activeInstance.endpointId])
      const { verdict } = who
      if (generation !== currentOpenGeneration()) return
      // For the emergency stop: another printer named itself there.
      if (who.verdict === 'mismatch') noteAnotherThere(this.activeInstance.apiUrl, who.foundId)
      if (verdict === 'mismatch' || verdict === 'refused') {
        printerPagesState.reason = `Another device has ${this.printerName}'s old address now.${lookingAgain(this.printerName)}`
        discoverPrinters(true).catch(() => {})
        return
      }
    }
    // Read before the await: another open may change the active printer meanwhile.
    const askedId = (this.activeInstance as { endpointId?: string | null } | undefined)?.endpointId
    const askedUrl = this.activeInstance?.apiUrl
    // Another open since this one began owns the page: this answer is not read (KAN-12618).
    const isCurrent = () => generation === currentOpenGeneration()
    const config = await appInit(this.activeInstance as never, this.$store.state.config.hostConfig, { isCurrent })
    if (!isCurrent()) return
    if (config.apiConfig.socketUrl && config.apiConnected && config.apiAuthenticated) {
      this.$socket.connect(config.apiConfig.socketUrl)
    }
    // KAN-12536: the printer's own 403 carried no session, so it is no "no access": the account may still hold the
    // printer online. Only a refusal of that route, which carries the session, is shown as "no access".
    if (config.localRefusal) await tryAccountAfterLocalRefusal({ printerId: askedId, apiUrl: askedUrl, isCurrent })
  }
}
