<template>
  <div
    class="new-printer"
    data-tid="new-printer"
  >
    <header class="new-printer__top">
      <span class="muon-wordmark">MUON3D</span>
      <p
        v-if="otherThere"
        role="alert"
        data-tid="new-printer-other-there"
      >
        {{ $t('app.muon.setup.stop.other_there') }}
      </p>
      <!-- While the Bluetooth sheet is up, the sheet holds it. -->
      <setup-stop
        v-if="!btOpen"
        :key="id"
        class="new-printer__stop"
        :button="heldHere || (unavailable && !!(wayClient || wayId))"
        :client="wayClient"
        :printer-id="wayId"
        :name="printerName"
      />
    </header>

    <main class="new-printer__body">
      <div
        v-if="!showWalk"
        class="new-printer__art"
        data-tid="new-printer-art"
      >
        <small>{{ $t('app.muon.new_printer.serial', { id: serial }) }}</small>
      </div>

      <div class="new-printer__frame">
        <router-link
          to="/"
          class="new-printer__back"
          data-tid="new-printer-back"
        >
          ‹ {{ $t('app.muon.new_printer.back') }}
        </router-link>

        <p
          v-if="mismatch && !route?.other && thereSuffix"
          class="new-printer__mismatch"
          role="alert"
          data-tid="new-printer-mismatch"
        >
          {{ $t('app.muon.new_printer.mismatch', { link: serial, printer: thereSuffix.toUpperCase() }) }}
        </p>

        <setup-moving
          v-if="moving"
          :can-open="answers && canOpenPrinterPage"
          :key-open="answers && !!(wayClient || wayId)"
          key-too
          @open="openPrinterPage"
        />

        <!-- Set up already: on the way to its own page. Nothing is claimed about it meanwhile. -->
        <v-progress-circular
          v-if="leaving"
          indeterminate
          color="primary"
          data-tid="new-printer-moving"
        />

        <template v-else-if="!showWalk">
          <span class="new-printer__eyebrow">{{ $t('app.muon.new_printer.eyebrow') }}</span>
          <h1 class="new-printer__title">
            {{ $t('app.muon.new_printer.title') }}
          </h1>
          <p class="new-printer__sub">
            {{ $t('app.muon.new_printer.sub') }}<span class="new-printer__wide">{{ $t('app.muon.new_printer.sub_of_printer') }}</span>.
          </p>

          <ol
            class="new-printer__card"
            data-tid="new-printer-rows"
          >
            <li
              class="new-printer__row"
              data-tid="new-printer-connection"
            >
              <span
                class="new-printer__dot"
                :class="{ 'is-ok': connectionOk }"
              ><frame-icon
                :name="connectionOk ? 'check' : 'wifi'"
                small
              /></span>
              <span data-tid="new-printer-connection-text">{{ connectionTitle }}</span>
            </li>
            <li
              v-for="(step, i) in steps"
              :key="step.id"
              class="new-printer__row"
              :data-tid="`new-printer-step-${step.id}`"
            >
              <span class="new-printer__n">{{ i + 1 }}</span>
              <span class="new-printer__dot"><frame-icon
                :name="step.icon"
                small
              /></span>
              <span>
                {{ step.title }}
                <span
                  v-if="step.note"
                  class="new-printer__note"
                  :class="{ 'new-printer__wide': step.wide }"
                >{{ step.note }}<span
                  v-if="step.more"
                  class="new-printer__wide"
                >{{ step.more }}</span></span>
              </span>
            </li>
          </ol>

          <div class="new-printer__actions">
            <button
              v-if="!mismatch && route?.kind !== 'none' && route?.kind !== 'lan'"
              type="button"
              class="lib-btn lib-btn--pri"
              data-tid="new-printer-start"
              :disabled="checking"
              @click="start"
            >
              {{ $t('app.muon.new_printer.start') }}
            </button>
            <router-link
              to="/"
              class="lib-btn"
              data-tid="new-printer-not-now"
            >
              {{ $t('app.muon.new_printer.not_now') }}
            </router-link>
          </div>
          <template v-if="nameless">
            <p
              class="new-printer__mismatch"
              role="alert"
              data-tid="new-printer-nameless"
            >
              {{ $t('app.muon.new_printer.nameless') }}
            </p>
            <button
              type="button"
              class="lib-btn"
              data-tid="new-printer-nameless-retry"
              @click="look"
            >
              {{ $t('app.muon.new_printer.try_again') }}
            </button>
          </template>
          <p
            v-if="route?.kind === 'none' || btNote"
            class="new-printer__mismatch"
            role="alert"
            data-tid="new-printer-unreachable"
          >
            {{ btNote || $t('app.muon.new_printer.unreachable') }}
          </p>
          <setup-own-wifi
            v-if="route?.kind === 'lan' && !mismatch"
            :name="printerName"
            :hint="id"
          />
          <button
            v-if="route?.kind === 'none'"
            type="button"
            class="lib-btn"
            data-tid="new-printer-retry"
            @click="look"
          >
            {{ $t('app.muon.new_printer.try_again') }}
          </button>
          <p class="new-printer__foot">
            {{ $t('app.muon.new_printer.footer') }}
          </p>
        </template>

        <!-- Step 1 onward (and the done state of a printer that is already set up): the same walkthrough /setup runs, on the same service. -->
        <div
          v-else
          class="new-printer__walk"
          data-tid="new-printer-walk"
        >
          <setup-wifi-steps
            :client="client"
            :auto-start="identityMatches"
            :encrypted-ways="encryptedWays"
            :check-printer="checkPrinter"
            says-reconnecting
            @encrypted-way="startBluetooth(heardNow())"
          >
            <template #done>
              <a
                class="lib-btn lib-btn--pri new-printer__open"
                :href="printerUrl"
                data-tid="new-printer-open"
                @click.exact="openFromLink"
              >{{ $t('app.muon.setup.open', { name: printerName }) }}</a>
            </template>
          </setup-wifi-steps>
        </div>
      </div>
    </main>

    <!-- Hosted Control, reaching the printer over Bluetooth: the same sheet as everywhere (it checks the code on the printer's screen). -->
    <bluetooth-setup-dialog
      v-if="btPrinter"
      v-model="btOpen"
      :printer="btPrinter"
      :lan="wayClient"
      :wanted="wanted"
      @another="onAnother"
      @differed="onDiffered"
      @finished="onBluetoothFinished"
    />
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { isNavigationFailure, NavigationFailureType } from 'vue-router'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import SetupWifiSteps from '@/components/muon-setup/SetupWifiSteps.vue'
import BluetoothSetupDialog from '@/components/muon-ble/BluetoothSetupDialog.vue'
import SetupOwnWifi from '@/components/muon-setup/SetupOwnWifi.vue'
import SetupMoving from '@/components/muon-setup/SetupMoving.vue'
import SetupStop from '@/components/muon-setup/SetupStop.vue'
import { OPENS_WITHIN_MS, READ_AGAIN_MS, SetupVisit, frontPage, mayBeMoving, moveToNormalPage, normalPageFor, openOwnPage, ownPage, readUntilAnswered, type SetupPrinter, type SetupVisitIs } from '@/services/muon-setup/arrival'
import { leaveSetup } from '@/services/muon-setup/page-from-setup'
import type { SetupClient } from '@/services/muon-setup/client'
import type { SetupState } from '@/services/muon-setup/types'
import { anotherId, anotherSighting, bluetoothPrinterFor, isMeant, readWho, resolveSetupRoute, sameSuffix, setupClientFor, suffixOf, type SetupRoute } from '@/services/muon-setup/route'
import { lanFetch } from '@/services/muon-cloud/discovery'
import { USE_BLUETOOTH, type EncryptedWay } from '@/services/wifi/plain-send'
import { resetSetupState, setupState } from '@/services/muon-setup/state'
import { holdsSetup } from '@/services/muon-setup/screen'
import { statedSuffix } from '@/services/muon-setup/waiting'
import { lookNearby, type NearbyPrinter } from '@/services/muon-ble/nearby'

interface NewPrinterStep {
  id: 'wifi' | 'name' | 'account';
  icon: string;
  title: string;
  note: string;
  wide?: boolean;
  more?: string;
}

/**
 * Start of set-up for a printer that is not set up yet (KAN-9303, frames
 * 2.22f and 2.22j). A new printer has no printer page, so its address,
 * `/printers/new/{id}` with `id` the identity suffix, opens
 * this first screen of Control's remote set-up. Start set-up goes on to step
 * 1 through the existing muon-setup service; Not now goes back to Printers,
 * and the card stays.
 *
 * Contract with MuonOS (KAN-9476): the printer's hotspot redirects to
 * `/printers/new/<identity suffix, lowercased>?from=hotspot`, where the suffix is
 * the 4-hex `suffix` from /server/muon/identity (the frames' "serial last 4").
 * `id` is matched
 * case-insensitively (367A and 367a are the same printer) and `from=hotspot`
 * is kept exactly as it is.
 *
 * `from=hotspot` says the page was opened through the printer's own hotspot
 * (KAN-9302): the first row then reads "Join the printer's hotspot".
 */
@Component({
  components: { FrameIcon, SetupMoving, SetupOwnWifi, SetupStop, SetupWifiSteps, BluetoothSetupDialog },
  metaInfo () {
    return { title: this.$t('app.muon.new_printer.title').toString() }
  }
})
export default class NewPrinter extends Vue {
  @Prop({ type: String, default: '' })
  readonly id!: string

  /** The full id of the printer that was chosen, where the way here chose one (`?p=`). */
  @Prop({ type: [String, Array], default: '' })
  readonly printer!: string | string[]

  @Prop({ type: [String, Array], default: '' })
  readonly from!: string | string[]

  started = false

  /** How set-up reaches this printer (KAN-9493): null until the look at it settles. */
  route: SetupRoute | null = null

  /** The look at the printer is still going: Start waits for it, so it cannot vanish a moment after load. */
  checking = true

  /** Hosted Control over Bluetooth: the printer the sheet is for, and whether it is open. */
  btPrinter: NearbyPrinter | null = null
  btOpen = false
  /** The address answered as another printer. */
  otherThere = false
  btNote = ''

  private lookup: AbortController | null = null
  private reader: number | null = null
  /** The read of the printer's state under way. */
  private pending: Promise<SetupState | null> | null = null

  private visit = new SetupVisit()
  visitIs: SetupVisitIs = 'open'
  /** This page's own address is being asked whether it opens its printer's page. */
  asking = false

  /**
   * The state held, where it is this printer's: every set-up of this tab shares it, and so does the printer Control has open.
   * One that gives no name counts where the way here has said that it leads to this printer.
   */
  get itsState (): SetupState | null {
    return (this.statedSuffix ? sameSuffix(this.statedSuffix, this.id) : sameSuffix(this.knownSuffix, this.id)) ? setupState.state : null
  }

  /** What of the printer's state the visit is judged by. */
  get visitFacts (): string {
    const state = this.itsState
    return `${state?.state} ${state?.needs_press} ${state?.driver?.client_id} ${setupState.local.changingWifi}`
  }

  @Watch('visitFacts', { immediate: true })
  onVisitFacts () {
    this.visitIs = this.visit.see(this.itsState, setupState.local)
  }

  /** This printer is set up, and not by this visit: the page is no set-up's. */
  get notASetup (): boolean {
    return this.visitIs === 'set-up-already' && this.showWalk && !this.mismatch && !this.otherThere && !this.btOpen
  }

  /** Where the list opens it, for a printer this page did not come from. Null where nothing here knows. */
  get listed (): string | null {
    const route = this.route
    if (!route || route.kind === 'origin') return null
    const apiUrl = route.kind === 'lan' ? route.origin : route.kind === 'bluetooth' ? route.lan?.origin ?? '' : ''
    return normalPageFor({ id: this.wanted, suffix: this.id, apiUrl })
  }

  get listPage (): string | null {
    return this.listed === this.unopened ? null : this.listed
  }

  /** The list's page for it that did not open from here: it counts as none. */
  unopened: string | null = null
  /** The person has pressed "Open": that press is never held back. */
  private pressed = false

  /** Whether it opens. Its file can come when this page has long drawn the stop: the last step then does not happen. */
  private async moveTo (page: string): Promise<boolean> {
    this.pressed = false
    const done = this.$router.beforeResolve((to, _from, next) => {
      if (to.path === page && this.stays && !this.pressed) next(false)
      else next()
    })
    const opened = await leaveSetup(page, this.$router, 'replace').then(() => true, error => {
      // It would ask who signs in: as at the printer's own address, this page then stays. The way there is taken back.
      if (isNavigationFailure(error, NavigationFailureType.redirected)) this.$router.replace(this.$route.fullPath).catch(() => undefined)
      return false
    })
    done()
    if (!opened && !this.stays) this.unopened = page
    return opened
  }

  get normalPage (): string | null {
    return this.notASetup ? this.listPage : null
  }

  /** While the Bluetooth sheet is up, the sheet says it. */
  get moving (): boolean {
    return !this.heldHere && !this.leaving && !this.btOpen && !this.mismatch && !this.otherThere &&
      mayBeMoving(this.itsState)
  }

  /** The printer is heard just now. */
  get answers (): boolean {
    return !setupState.unreachable && setupState.disconnectedSince === null
  }

  /** The printer's software has no phone set-up, or it could not say what it is. */
  get unavailable (): boolean {
    return setupState.unavailable
  }

  /** This page's own address, where the printer did not say its four characters when asked who it is. */
  get originSilent (): boolean {
    return this.route?.kind === 'origin' && !this.route.suffix
  }

  /** The four characters in the name the state held gives, '' where it gives none. */
  get statedSuffix (): string {
    return statedSuffix(setupState.state)
  }

  /**
   * That address, with a state that names this link's printer. The address can as well be another printer's page serving
   * this link, so a state naming another, or none, is not this printer's.
   */
  get ownUnnamed (): boolean {
    return this.originSilent && sameSuffix(this.statedSuffix, this.id)
  }

  /** That address, silent, and a state that gives no name: nothing says which printer answers. */
  get nameless (): boolean {
    return this.originSilent && !!setupState.state && !this.statedSuffix && !this.route?.other
  }

  get canOpenPrinterPage (): boolean {
    return this.route?.kind === 'origin' ? !!ownPage(this.itself) : !!this.listPage
  }

  /** The printer of this link. */
  get itself (): SetupPrinter {
    return { name: this.itsState?.printer?.name, suffix: this.id }
  }

  openPrinterPage () {
    const page = this.listPage
    this.pressed = true
    if (this.route?.kind === 'origin') openOwnPage(this.itself)
    else if (page) leaveSetup(page, this.$router).catch(() => { this.unopened = page })
  }

  /** "Open" on a page that stays: inside Control where the list has its page, so that a stop's notice stays. Else a plain link. */
  openFromLink (event: MouseEvent) {
    if (!this.listPage) return
    event.preventDefault()
    this.openPrinterPage()
  }

  /**
   * The stop is drawn, and somebody may be aiming at it: from here on this page never moves by itself. "Open" is there for
   * the person.
   */
  stays = false

  /** Software without a phone set-up has the stop drawn as well. */
  @Watch('unavailable', { immediate: true })
  onUnavailable (unavailable: boolean) {
    if (unavailable) this.stays = true
  }

  get leaving (): boolean {
    return this.notASetup && !this.stays && (this.asking || !!this.normalPage)
  }

  get heldHere (): boolean {
    return this.notASetup && !this.leaving
  }

  /** The one try to move on. It ends on the printer's page, or this page stays. */
  @Watch('notASetup')
  async moveOn () {
    if (!this.notASetup || this.asking || this.stays) return
    // The question before the move and the move itself have these seconds together.
    const timer = window.setTimeout(() => { this.stays = true }, OPENS_WITHIN_MS)
    let opens = false
    if (this.normalPage) {
      opens = await this.saysItself() && !this.stays && !!this.normalPage && await this.moveTo(this.normalPage)
    } else if (this.route?.kind === 'origin') {
      const lookup = this.lookup
      this.asking = true
      const state = await this.readAgain()
      const still = lookup === this.lookup && !lookup?.signal.aborted
      // Also not where the answer names another printer.
      opens = this.asking = still && this.notASetup && state?.state === 'complete' && !this.stays && await moveToNormalPage(this.itself, () => !this.stays)
    }
    window.clearTimeout(timer)
    // Not set up after all, or another printer's: then no stop was drawn, and nothing is settled.
    if (!opens && this.notASetup) this.stays = true
  }

  /**
   * The state on this page is shared with the printer Control has open. So before the page moves, the address is asked once
   * more who is there and how far its set-up is. True only where this printer says that it is set up.
   */
  private async saysItself (): Promise<boolean> {
    const lookup = this.lookup
    this.asking = true
    const [who, state] = await Promise.all([this.checkPrinter(), this.readAgain()])
    this.asking = false
    if (lookup !== this.lookup || lookup?.signal.aborted) return false
    if (who === 'mismatch') this.otherThere = true
    return who === 'match' && state?.state === 'complete'
  }

  get wanted (): string {
    const id = Array.isArray(this.printer) ? this.printer[0] : this.printer
    return /^[0-9a-f]{64}$/i.test(id ?? '') ? id!.toLowerCase() : ''
  }

  /** The printer says its set-up is complete: nothing to start, only the way on. */
  get complete (): boolean {
    return this.itsState?.state === 'complete'
  }

  /** The walkthrough shows: set-up started here, or the printer is already set up. */
  get showWalk (): boolean {
    return this.started || (this.complete && (this.identityMatches || this.ownUnnamed))
  }

  /**
   * The printer answered, and it is the one this link is for. Only then does set-up start by itself
   * or show a finished printer: an unknown or other printer waits for the person to press Start.
   */
  get identityMatches (): boolean {
    return this.knownSuffix !== '' && !this.mismatch
  }

  get printerName (): string {
    return (this.mismatch ? undefined : this.itsState?.printer?.name) ?? this.serial
  }

  /** The printer's own page: a plain link that loads Control fresh, as /setup's "Open" does. */
  get printerUrl (): string {
    return this.listed ? new URL(this.listed.slice(1), frontPage()).href : ownPage(this.itself) ?? frontPage().href
  }

  get viaHotspot (): boolean {
    return (Array.isArray(this.from) ? this.from[0] : this.from) === 'hotspot'
  }

  /** "…4F2K": the last four of the serial, as the card shows it. */
  get serial (): string {
    return this.id.trim().toUpperCase()
  }

  /**
   * The printer's own identity suffix, from Moonraker /server/muon/identity
   * (the same 4 hex as in "Boxwood · 367A"). Empty while unknown: not
   * asked yet, no answer, an error, a timeout or no such field.
   */
  get knownSuffix (): string {
    return this.route && 'suffix' in this.route ? this.route.suffix : ''
  }

  /** The link is for another printer than the one that answered. */
  get mismatch (): boolean {
    return !!this.route?.other || (this.knownSuffix !== '' && this.knownSuffix.toLowerCase() !== this.id.trim().toLowerCase()) ||
      this.anotherAnswers || (this.originSilent && !!setupState.state && !this.ownUnnamed)
  }

  /** At this page's own address the state names another printer. That counts over what was said there before: the address can pass on. */
  get anotherAnswers (): boolean {
    return this.route?.kind === 'origin' && this.statedSuffix !== '' && !sameSuffix(this.statedSuffix, this.id)
  }

  /** Or it is news of the printer Control has open. The address itself says which, and is asked until it does. */
  @Watch('anotherAnswers')
  onAnotherAnswers (another: boolean) {
    if (another) readUntilAnswered(() => this.readAgain(), () => this.anotherAnswers && this.reader !== null)
  }

  /** The four characters of the printer that answered. */
  get thereSuffix (): string {
    return this.anotherAnswers ? this.statedSuffix : this.knownSuffix
  }

  get hotspotSsid (): string {
    return setupState.state?.hotspot?.ssid ?? this.$t('app.muon.new_printer.hotspot_name_unknown').toString()
  }

  /** "Connected over Bluetooth" only with a real Bluetooth link (a page that merely could use it is not connected). */
  get bluetoothLinked (): boolean {
    return this.route?.kind === 'bluetooth' && !!this.route.printer?.held
  }

  /** True only when something is really reached or found: a tick is a claim. */
  get connectionOk (): boolean {
    if (this.viaHotspot) return true
    if (this.checking || !this.route) return false
    return this.route.kind === 'origin' || this.route.kind === 'lan' || (this.route.kind === 'bluetooth' && !!this.route.printer)
  }

  get connectionTitle (): string {
    if (this.viaHotspot) return this.$t('app.muon.new_printer.connected.hotspot').toString()
    if (this.checking || !this.route) return this.$t('app.muon.new_printer.connected.looking', { id: this.serial }).toString()
    if (this.route.kind === 'none') return this.$t('app.muon.new_printer.connected.not_found').toString()
    if (this.route.kind === 'bluetooth') {
      if (!this.route.printer) return this.$t('app.muon.new_printer.connected.choose').toString()
      return this.$t(this.bluetoothLinked ? 'app.muon.new_printer.connected.bluetooth' : 'app.muon.new_printer.connected.found').toString()
    }
    return this.$t('app.muon.new_printer.connected.network').toString()
  }

  get steps (): NewPrinterStep[] {
    return [
      this.viaHotspot
        ? {
            id: 'wifi',
            icon: 'wifi',
            title: this.$t('app.muon.new_printer.steps.hotspot').toString(),
            note: this.hotspotSsid
          }
        : {
            id: 'wifi',
            icon: 'wifi',
            title: this.$t('app.muon.new_printer.steps.wifi').toString(),
            note: this.$t('app.muon.new_printer.steps.wifi_note').toString(),
            wide: true
          },
      {
        id: 'name',
        icon: 'edit',
        title: this.$t('app.muon.new_printer.steps.name').toString(),
        note: this.$t('app.muon.new_printer.steps.name_note').toString(),
        wide: true
      },
      {
        id: 'account',
        icon: 'user',
        title: this.$t('app.muon.new_printer.steps.account').toString(),
        note: this.$t('app.muon.new_printer.steps.account_note').toString(),
        more: this.$t('app.muon.new_printer.steps.account_more').toString()
      }
    ]
  }

  get client (): SetupClient {
    return setupClientFor(this.route)
  }

  /** The way whose printer is known to be this one: its four characters were read on it. Null otherwise. */
  get wayClient (): SetupClient | null {
    const route = this.route
    // Another printer answers at that address: no stop from this page goes there.
    if (!route || this.otherThere || this.mismatch) return null
    if (route.kind === 'bluetooth') return route.lan ? setupClientFor({ kind: 'lan', ...route.lan }) : null
    // This page's own address, and the state names this printer: its stop goes there.
    if (this.ownUnnamed) return this.client
    if (route.kind === 'none' || !sameSuffix(route.suffix, this.id)) return null
    return this.client
  }

  /** Its full id, where the Bluetooth sighting of this very printer has one. */
  get wayId (): string {
    const heard = this.btPrinter ?? (this.route?.kind === 'bluetooth' ? this.route.printer : null)
    const id = heard?.endpointId ?? ''
    return id && !anotherId(this.wanted, id) && !this.differed.includes(id) && sameSuffix(suffixOf(heard!.localName) || suffixOf(heard!.display), this.id) ? id : ''
  }

  /** Devices whose characters were not the same: nothing goes to them. */
  differed: string[] = []

  onDiffered (printer: NearbyPrinter) {
    if (printer.endpointId) this.differed.push(printer.endpointId)
  }

  /** The same page for another printer: nothing of the one before stays, least of all where its stop goes. */
  @Watch('id')
  @Watch('printer')
  onId () {
    if (this.started || this.pending) this.client.stop()
    this.pending = null
    this.started = false
    this.btOpen = false
    this.btPrinter = null
    this.btNote = ''
    this.visit = new SetupVisit()
    this.visitIs = 'open'
    this.returns++
    this.unopened = null
    this.stays = false
    this.pressed = false
    // Nothing of the printer before stays: not its state, its words or where its stop went.
    resetSetupState()
    return this.look()
  }

  heardNow (): NearbyPrinter | null {
    return bluetoothPrinterFor(this.id, { printer: this.wanted })
  }

  /** Bluetooth, when this printer is heard right now (KAN-12698). A secure name would already be the route. */
  get encryptedWays (): EncryptedWay[] {
    // Only a LAN route at a plain address ever asks.
    if (this.route?.kind !== 'lan' || !this.client.sendsPlain?.()) return []
    return this.heardNow() ? [{ id: 'bluetooth', label: USE_BLUETOOTH }] : []
  }

  /** Who answers where the password would go, asked anew: the address can have become another's since the page loaded. */
  async checkPrinter (): Promise<'match' | 'mismatch' | 'unknown'> {
    const route = this.route
    if (route?.kind !== 'origin' && route?.kind !== 'lan') return 'unknown'
    const said = route.kind === 'origin'
      ? await readWho('')
      : await readWho(route.origin, { fetchImpl: (url, init) => lanFetch(url, { ...init, redirect: 'error' }) })
    return isMeant({ suffix: this.id, id: this.wanted }, said)
  }

  created () {
    // Left by the set-up of another printer before this page: nothing at this address said it.
    if (this.statedSuffix && !sameSuffix(this.statedSuffix, this.id)) resetSetupState()
    document.addEventListener('visibilitychange', this.comeBack)
    this.reader = window.setInterval(() => { if (!this.started) this.readAgain() }, READ_AGAIN_MS)
    return this.look()
  }

  /** Its state can be read from here: over Bluetooth only its window does. */
  get onNetwork (): boolean {
    return this.route?.kind === 'origin' || this.route?.kind === 'lan'
  }

  /**
   * The state of a printer on this network, read once more: it can have been set up, or be at work, since the last look.
   * Null where nothing answered. A read under way is the one everybody waits for.
   */
  readAgain (): Promise<SetupState | null> {
    if (this.pending) return this.pending
    if (document.visibilityState === 'hidden' || !this.onNetwork) return Promise.resolve(null)
    const read = this.pending = Promise.resolve(this.client.get())
      .then(state => {
        this.waitForPress()
        return state
      })
      .catch(() => null)
      .finally(() => { this.pending = null })
    return read
  }

  /** The page was shown, hidden, left or turned to another printer: what an earlier return still waits for ends. */
  private returns = 0

  /** Back on a page left open. It is judged anew only where the printer answered: the state held is from before. */
  async comeBack () {
    const mine = ++this.returns
    if (document.visibilityState === 'hidden') return
    const ended = this.visit.ended
    if (!await readUntilAnswered(() => this.readAgain(), () => mine === this.returns && this.onNetwork && !this.unavailable)) return
    if (ended) this.visit.again(setupState.local)
    this.onVisitFacts()
    await this.moveOn()
  }

  /** One look at the printer, to check the link is for it and to find how to reach it: the page's own origin when the
   * printer served it, else its LAN address or Bluetooth (hosted Control). Any error leaves the suffix unknown, which
   * allows set-up. Also the "Try again" of a printer that was not found. */
  async look () {
    this.lookup?.abort()
    const lookup = this.lookup = new AbortController()
    this.checking = true
    this.route = null
    this.otherThere = false
    try {
      const route = await resolveSetupRoute(this.id, lookup.signal, { printer: this.wanted })
      if (!lookup.signal.aborted) {
        this.route = route
        this.otherThere = !!route.other
        Promise.resolve(this.wayClient?.learnPrinter?.(this.id, this.wanted))
          .then(another => { if (another && !lookup.signal.aborted) this.otherThere = true })
          .catch(() => {})
        // A look at the set-up state, so a printer that is already set up shows that and not "Start set-up".
        // After the route settles, so it asks the printer the route found, not the page's own origin on hosted Control.
        if (route.kind === 'origin' || route.kind === 'lan') Promise.resolve(this.client.get()).then(this.waitForPress).catch(() => null)
      }
    } catch {
      if (!lookup.signal.aborted) this.route = { kind: 'origin', suffix: '' }
    } finally {
      if (!lookup.signal.aborted) this.checking = false
    }
  }

  async start () {
    if (this.checking || this.mismatch || !this.route || this.route.kind === 'none') return
    if (this.route.kind === 'bluetooth') return this.startBluetooth(this.route.printer)
    if (this.route.kind === 'lan') return
    this.started = true
    this.client.start()
  }

  /** A page that was reloaded goes on where it was; and one set up, with only the first press of its knob missing, listens. */
  waitForPress () {
    if (this.lookup?.signal.aborted || this.started || this.route?.kind !== 'origin' || !(this.identityMatches || this.ownUnnamed)) return
    const mine = !this.complete && holdsSetup(this.itsState, setupState.local)
    if (!mine && !(this.complete && this.itsState?.needs_press)) return
    this.started = true
    this.client.start()
  }

  /** From the click (the browser's chooser needs one): the printer heard already, or the one the person picks. */
  async startBluetooth (heard: NearbyPrinter | null) {
    this.btNote = ''
    const printer = heard ?? await lookNearby()
    if (!printer) return
    const named = suffixOf(printer.localName) || suffixOf(printer.display)
    if (!sameSuffix(named, this.id)) {
      this.btNote = this.$t('app.muon.new_printer.mismatch', { link: this.serial, printer: named.toUpperCase() || '?' }).toString()
      return
    }
    if (anotherSighting(this.wanted, printer)) return this.onAnother()
    this.btPrinter = printer
    this.btOpen = true
  }

  /** Another printer with these four characters than the one that was chosen: nothing goes to it. */
  onAnother () {
    this.btOpen = false
    this.btPrinter = null
    this.btNote = this.$t('app.muon.setup.stop.other_there').toString()
  }

  onBluetoothFinished () {
    this.btOpen = false
    this.$router.push('/').catch(() => undefined)
  }

  beforeDestroy () {
    this.returns++
    document.removeEventListener('visibilitychange', this.comeBack)
    if (this.reader !== null) window.clearInterval(this.reader)
    this.reader = null
    this.lookup?.abort()
    // Left before anything was set: the printer is as new as it was, and free for the next device.
    if (this.started && setupState.state?.state === 'new') this.client.release()
  }

  destroyed () {
    if (this.started || this.pending) this.client.stop()
  }
}
</script>

<style lang="scss" scoped>
.new-printer {
  min-height: 100vh;
  color: var(--m3d-text);
}

.new-printer__top {
  display: flex;
  align-items: center;
  padding: 16px 24px;
}

.new-printer__stop {
  margin-left: auto;
}

.new-printer__body {
  display: grid;
  grid-template-columns: minmax(0, 320px) minmax(0, 480px);
  gap: 40px;
  justify-content: center;
  align-items: start;
  padding: 24px 16px;
}

.new-printer__art {
  display: flex;
  align-items: flex-end;
  min-height: 220px;
  padding: 16px;
  border-radius: 12px;
  background: var(--m3d-surface, rgba(127, 127, 127, 0.1));
  color: var(--m3d-text-muted);
}

.new-printer__frame {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  grid-column: 2;
}

.new-printer__back {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-size: 12.5px;
}

.new-printer__eyebrow {
  font-size: var(--m3d-text-sm);
  letter-spacing: 0.08em;
  color: var(--m3d-text-muted);
}

.new-printer__title {
  margin: 0;
  font-size: 24px;
  line-height: 32px;
}

.new-printer__sub,
.new-printer__foot {
  margin: 0;
  color: var(--m3d-text-muted);
}

.new-printer__foot {
  font-size: 12.5px;
  line-height: 18px;
}

.new-printer__card {
  align-self: stretch;
  margin: 8px 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--m3d-line, rgba(127, 127, 127, 0.3));
  border-radius: 12px;
}

.new-printer__row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 48px;
  padding: 8px 16px;

  & + & {
    border-top: 1px solid var(--m3d-line, rgba(127, 127, 127, 0.3));
  }
}

.new-printer__n {
  width: 16px;
  color: var(--m3d-text-muted);
  text-align: center;
}

.new-printer__dot {
  display: inline-flex;
  width: 28px;
  height: 28px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;

  &.is-ok {
    color: var(--m3d-ok, #1a7f4b);
  }
}

.new-printer__note {
  display: block;
  color: var(--m3d-text-muted);
  font-size: var(--m3d-text-sm);
}

.new-printer__mismatch {
  margin: 8px 0;
  padding: 12px 16px;
  border-radius: 12px;
  border: 1px solid var(--m3d-line, rgba(127, 127, 127, 0.3));
}

.new-printer__actions {
  display: flex;
  gap: 12px;

  .lib-btn {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
  }
}

.new-printer__walk {
  align-self: stretch;
}

.new-printer__open {
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  text-decoration: none;
}

@media (max-width: 899px) {
  .new-printer__body {
    grid-template-columns: minmax(0, 1fr);
  }

  .new-printer__art {
    display: none;
  }

  .new-printer__frame {
    grid-column: 1;
  }
}

@media (max-width: 699px) {
  .new-printer__wide {
    display: none;
  }

  .new-printer__top {
    padding: 12px;
  }

  .new-printer__actions {
    align-self: stretch;
    flex-direction: column;
  }
}
</style>
