<template>
  <v-app-bar
    app
    clipped-left
    flat
    class="app-header"
    :class="{ 'app-header--phone': phone, 'app-header--suite': v3, 'app-header--printer': printerFrame }"
    color="transparent"
    extension-height="46"
    :height="phone ? $globals.HEADER_HEIGHT_PHONE : $globals.HEADER_HEIGHT"
  >
    <cloud-suite-selector v-if="v3" />

    <!-- A phone: the printer you're on, its alerts, and the emergency stop. -->
    <template v-if="phone">
      <printer-switch-button
        v-if="printerFrame"
        phone
      />
      <router-link
        v-else-if="!v3"
        to="/"
        class="app-header__brand app-header__brand--grow"
        aria-label="MUON3D Control, all printers"
        :aria-current="onHome ? 'page' : undefined"
        data-tid="header-brand"
      >
        <span
          class="muon-wordmark"
          data-tid="header-wordmark"
        >MUON3D</span>
        <!-- Not drawn: it keeps the two words apart, as in SuiteSelector.vue. -->
        {{ ' ' }}
        <span
          class="app-header__brand-rule"
          aria-hidden="true"
        />
        <span
          class="app-header__product"
          data-tid="header-product"
        >Control</span>
      </router-link>

      <div class="app-header__actions">
        <!-- On a printer, Quick actions take the search icon's place; with none chosen, search stays. -->
        <quick-actions-menu v-if="showQuickActions" />
        <button
          v-else
          type="button"
          class="app-header__icon"
          :aria-label="searchText"
          data-tid="command-bar-open"
          @click="openCommands"
        >
          <frame-icon name="search" />
        </button>
        <cloud-account-menu
          v-if="!printerFrame"
          :stop-name-of="stopInAccountMenu ? stopTargetName : null"
          :aim-stop="aimStop"
        />
        <notices-bell :printer="printerNotices" />
      </div>

      <header-stop
        v-if="stopMode === 'octagon'"
        class="app-header__stop"
        :name-of="stopTargetName"
        :point="pointAtStop"
        :aim="aimStop"
      />
      <stop-menu
        v-else-if="stopMode === 'menu' && !stopInAccountMenu"
        class="app-header__stop"
        :name-of="stopTargetName"
        :point="pointAtStop"
        :aim="aimStop"
      />
    </template>

    <!-- A computer: where you are, what the printer is doing, the emergency stop. -->
    <template v-else>
      <router-link
        v-if="!v3"
        to="/"
        class="app-header__brand"
        aria-label="MUON3D Control, all printers"
        :aria-current="onHome ? 'page' : undefined"
        data-tid="header-brand"
      >
        <span
          class="muon-wordmark"
          data-tid="header-wordmark"
        >MUON3D</span>
        {{ ' ' }}
        <span
          class="app-header__brand-rule"
          aria-hidden="true"
        />
        <span
          class="app-header__product"
          data-tid="header-product"
        >Control</span>
      </router-link>

      <printer-switch-button v-if="printerFrame" />
      <nav
        v-else-if="!v3 && !onHome"
        class="app-header__places"
        aria-label="Muon3D"
        data-tid="header-places"
      >
        <router-link
          to="/"
          class="app-header__place"
          data-tid="header-place-printers"
        >
          Printers
        </router-link>
        <span class="app-header__place app-header__place--on">{{ placeName }}</span>
      </nav>

      <button
        type="button"
        class="app-header__cmd"
        :aria-label="searchText"
        data-tid="command-bar-open"
        @click="openCommands"
      >
        <frame-icon
          name="search"
          small
        />
        <span class="app-header__cmd-text">{{ searchText }}</span>
        <kbd class="app-header__cmd-keys">{{ commandKeys }}</kbd>
      </button>

      <div class="app-header__actions">
        <app-save-config-and-restart-btn
          v-if="!sectionContext.foreign && socketConnected && klippyReady && authenticated && showSaveConfigAndRestartForPendingChanges"
          :loading="hasWait($waits.onSaveConfig)"
          :disabled="saveRestartBlocked"
          @click="saveConfigAndRestart"
        />

        <app-upload-and-print-btn
          v-if="printerFrame && !sectionContext.foreign && authenticated && socketConnected && showUploadAndPrint"
          :tooltip="uploadTooltip"
          @upload="handleUploadAndPrint"
        />

        <quick-actions-menu v-if="showQuickActions" />

        <v-tooltip
          v-if="!sectionContext.foreign && printerFrame && authenticated && socketConnected && topNavPowerToggle"
          bottom
        >
          <template #activator="{ on, attrs }">
            <app-btn
              fab
              small
              :elevation="0"
              color="transparent"
              :disabled="topNavPowerDeviceDisabled"
              v-bind="attrs"
              v-on="on"
              @click="handlePowerToggle()"
            >
              <v-icon>
                {{ topNavPowerDeviceOn ? '$powerOn' : '$powerOff' }}
              </v-icon>
            </app-btn>
          </template>
          <span>{{ $t(`app.general.label.turn_device_${topNavPowerDeviceOn ? 'off' : 'on'}`, { device: topNavPowerToggle.name }) }}</span>
        </v-tooltip>

        <cloud-account-menu
          :stop-name-of="stopInAccountMenu ? stopTargetName : null"
          :aim-stop="aimStop"
        />

        <notices-bell :printer="printerNotices" />
      </div>

      <header-stop
        v-if="stopMode === 'octagon'"
        class="app-header__stop"
        :name-of="stopTargetName"
        :point="pointAtStop"
        :aim="aimStop"
      />
      <stop-menu
        v-else-if="stopMode === 'menu' && !stopInAccountMenu"
        class="app-header__stop"
        :name-of="stopTargetName"
        :point="pointAtStop"
        :aim="aimStop"
      />
    </template>

    <input
      ref="uploadInput"
      type="file"
      :accept="gcodeAccept"
      class="app-header__upload"
      tabindex="-1"
      aria-hidden="true"
      @change="onUploadPicked"
    >

    <pending-changes-dialog
      v-if="pendingChangesDialogOpen"
      v-model="pendingChangesDialogOpen"
      @save="saveConfigAndRestart(true)"
    />
  </v-app-bar>
</template>

<script lang="ts">
import { deferred } from '@/services/muon-cloud/deferred-open'
import { controlHomeV3, searchLabel } from '@/services/flags'
import { activeSlug } from '@/services/printer-pages'
import { printerAtWork } from '@/services/updates/after-print'
import CloudAccountMenu, { signedOut } from '@/components/muon-cloud/CloudAccountMenu.vue'
import NoticesBell from '@/components/muon-cloud/NoticesBell.vue'
import { Component, Mixins } from 'vue-property-decorator'
import HeaderStop from './HeaderStop.vue'
import StopMenu from './StopMenu.vue'
import { headerStopMode, type HeaderStopMode } from '@/services/control/header-stop-mode'
import { emergencyStop, NO_NAME, openPrinter } from '@/services/control/emergency-stop'
import { notOpenYet, pageWaitsFor } from '@/router/printerSlugSource'
import PendingChangesDialog from '@/components/settings/PendingChangesDialog.vue'
import AppSaveConfigAndRestartBtn from './AppSaveConfigAndRestartBtn.vue'
import AppUploadAndPrintBtn from './AppUploadAndPrintBtn.vue'
import PrinterSwitchButton from './PrinterSwitchButton.vue'
import QuickActionsMenu from './QuickActionsMenu.vue'
import FrameMixin from '@/mixins/frame'
import ServicesMixin from '@/mixins/services'
import FilesMixin, { uploadErrorText } from '@/mixins/files'
import consola from 'consola'
import BrowserMixin from '@/mixins/browser'
import { SocketActions } from '@/api/socketActions'
import { addToSelectedQueue, queueOptions } from '@/services/print-start/queue-add'
import { EventBus } from '@/eventBus'
import { isModelFile } from '@/services/jobs/model'
import { MODEL_ACCEPT } from '@/services/slicer-bridge/model-files'
import { stopHighlight } from '@/services/control/stop-highlight'
import type { OutputPin } from '@/store/printer/types'
import type { Device } from '@/store/power/types'

/**
 * The header answers three questions in order: where am I (Muon3D, the
 * printer), what is this printer doing (its status, beside its name), and
 * how do I stop it (at the far end: services/control/header-stop-mode.ts).
 * On a page with no printer it names the page instead.
 */
@Component({
  components: {
    CloudAccountMenu,
    NoticesBell,
    PendingChangesDialog,
    HeaderStop,
    StopMenu,
    AppSaveConfigAndRestartBtn,
    AppUploadAndPrintBtn,
    PrinterSwitchButton,
    QuickActionsMenu,
    // Keep the explicit async import separate from the auto-registered component.
    CloudSuiteSelector: () => import('./SuiteSelector.vue')
  }
})
export default class AppBar extends Mixins(FrameMixin, ServicesMixin, FilesMixin, BrowserMixin) {
  pendingChangesDialogOpen = false

  get v3 () {
    return controlHomeV3(this.$store.getters['config/getHostConfig'])
  }

  get phone (): boolean {
    return this.isMobileViewport
  }

  /**
   * Which stop the bar has: never greyed or taken away for a lost connection, as a press then goes every other way
   * (KAN-12607). A printer the page could not start on counts as open: a stop still goes to it (KAN-12763).
   */
  /** A press that could not stop anything pointed here (KAN-13515). */
  get pointAtStop (): boolean {
    return stopHighlight.on
  }

  get stopMode (): HeaderStopMode {
    return headerStopMode(this.$route, { open: !!activeSlug() || !!deferred.printer, foreign: this.sectionContext.foreign })
  }

  /** The one notification icon carries this printer's warnings and notifications too. */
  get printerNotices (): boolean {
    // Not on the page of a printer that is not open: the open one's warnings would read as its own (KAN-13817).
    return !this.sectionContext.foreign && !pageWaitsFor(this.$route) && this.authenticated && this.socketConnected
  }

  /** Quick actions are on every printer's bar; each says why it cannot run when it cannot. */
  get showQuickActions (): boolean {
    return !this.sectionContext.foreign && this.printerFrame
  }

  /** The name the stop would go to. '' when nothing says. */
  stopTargetName (): string {
    // What it was saved as first: with the printer gone, the page's title is only the product's.
    const target = openPrinter(this.$store)
    const name = target?.savedName ?? target?.name ?? ''
    return name === NO_NAME ? '' : name
  }

  /**
   * Signed out, the header already has a three-dot menu (the account's rows): the stop is its first entry, so there is
   * only ever one (KAN-13126).
   */
  get stopInAccountMenu (): boolean {
    // Not on a phone's printer page, which has no account button to hold it.
    return this.stopMode === 'menu' && !(this.phone && this.printerFrame) && signedOut(this.$store)
  }

  /** A page with no printer names itself: Printers, Fleet, Slice. */
  get placeName (): string {
    if (this.$route.path === '/') return 'Printers'
    if (this.$route.name === 'Slice (no printer)') return 'Slice'
    if (this.$route.name?.startsWith('Library')) return 'Library'
    if (this.$route.name?.startsWith('Account')) return 'Account'
    return this.$route.name ?? ''
  }

  /** All printers (`/`): the brand link is the current page there, since no other place in the bar is (KAN-7821). */
  get onHome (): boolean {
    return this.$route?.path === '/'
  }

  /** Storyboard v3 (frame 2.1): the box says what it finds. */
  get searchText (): string {
    return searchLabel(this.$store.getters['config/getHostConfig'])
  }

  openCommands () {
    EventBus.bus.$emit('command-bar')
  }

  /** ⌘ K on a Mac, Ctrl K elsewhere. */
  get commandKeys (): string {
    return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘ K' : 'Ctrl K'
  }

  /** The printer open as the button goes down, whatever page is shown by the time the click comes. */
  aimStop () {
    const target = openPrinter(this.$store)
    return Object.assign(() => emergencyStop(this, target), { printer: target?.name })
  }

  created () {
    EventBus.bus.$on('upload-file', this.pickUpload)
  }

  beforeDestroy () {
    EventBus.bus.$off('upload-file', this.pickUpload)
  }

  /** U: choose a file to print, as the upload button does. */
  pickUpload () {
    (this.$refs.uploadInput as HTMLInputElement | undefined)?.click()
  }

  async onUploadPicked (event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (file) await this.handleUploadAndPrint(file)
  }

  get saveConfigPending (): boolean {
    return this.$store.getters['printer/getSaveConfigPending'] as boolean
  }

  get saveConfigPendingItems (): Record<string, Record<string, string>> {
    return this.$store.getters['printer/getSaveConfigPendingItems'] as Record<string, Record<string, string>>
  }

  get showSaveConfigAndRestartForPendingChanges (): boolean {
    if (!this.showSaveConfigAndRestart || !this.saveConfigPending) {
      return false
    }

    const sectionsToIgnore = this.sectionsToIgnorePendingConfigurationChanges

    return (
      sectionsToIgnore.length === 0 ||
      Object.keys(this.saveConfigPendingItems)
        .filter(key => !sectionsToIgnore.includes(key))
        .length > 0
    )
  }

  get devicePowerComponentEnabled () {
    return this.$store.getters['server/componentSupport']('power')
  }

  get showSaveConfigAndRestart (): boolean {
    return this.$store.state.config.uiSettings.general.showSaveConfigAndRestart as boolean
  }

  get sectionsToIgnorePendingConfigurationChanges (): string[] {
    return this.$store.state.config.uiSettings.general.sectionsToIgnorePendingConfigurationChanges as string[]
  }

  get showUploadAndPrint (): boolean {
    return this.$store.state.config.uiSettings.general.showUploadAndPrint
  }

  get topNavPowerToggle () {
    const topNavPowerToggle = this.$store.state.config.uiSettings.general.topNavPowerToggle as string | null

    if (!topNavPowerToggle) return null

    const [name, type] = topNavPowerToggle.split(':')

    switch (type) {
      case 'klipper': {
        const device = this.$store.getters['printer/getPinByName'](name) as OutputPin | undefined

        return {
          type,
          name: device?.prettyName ?? name,
          device
        }
      }

      default: {
        const device = this.$store.getters['power/getDeviceByName'](topNavPowerToggle) as Device

        return {
          type: 'moonraker' as const,
          name: topNavPowerToggle,
          device
        }
      }
    }
  }

  get topNavPowerDeviceOn (): boolean {
    const { type, device } = this.topNavPowerToggle || {}

    if (!device) return false

    switch (type) {
      case 'moonraker':
        return device.status === 'on'

      case 'klipper':
        return device.value !== 0
    }

    return false
  }

  get topNavPowerDeviceDisabled (): boolean {
    const { type, device } = this.topNavPowerToggle || {}

    if (!device) return true

    switch (type) {
      case 'moonraker':
        return (this.printerPrinting && device.locked_while_printing) || ['init', 'error'].includes(device.status) || (!this.devicePowerComponentEnabled)

      case 'klipper':
        return !this.klippyReady
    }

    return true
  }

  get enableKeyboardShortcuts (): boolean {
    return this.$store.state.config.uiSettings.general.enableKeyboardShortcuts
  }

  /** What U's picker takes: the G-code root's own list, as the header's upload button uses. */
  get gcodeAccept (): string {
    const root = this.$store.getters['files/getRootProperties']('gcodes') as { accepts?: string[] } | undefined
    return [...(root?.accepts ?? []), ...MODEL_ACCEPT].join(',')
  }

  async handlePowerToggle () {
    const { type, device } = this.topNavPowerToggle || {}

    if (!device) return

    const confirmOnPowerDeviceChange = this.$store.state.config.uiSettings.general.confirmOnPowerDeviceChange

    const turnOff = this.topNavPowerDeviceOn
    const name = this.topNavPowerToggle?.name ?? 'the power'
    const result = (
      !confirmOnPowerDeviceChange ||
      await this.$confirm(
        turnOff ? 'Whatever runs from it loses power at once.' : 'It switches on straight away.',
        { title: `Turn ${name} ${turnOff ? 'off' : 'on'}?`, buttonTrueText: turnOff ? 'Turn off' : 'Turn on', danger: turnOff }
      )
    )

    if (result) {
      switch (type) {
        case 'moonraker': {
          const state = (device.status === 'on') ? 'off' : 'on'
          SocketActions.machineDevicePowerToggle(device.device, state)
          break
        }

        case 'klipper': {
          const value = (device.value !== 0) ? 0 : device.scale
          this.sendGcode(`SET_PIN PIN=${device.name} VALUE=${value}`, `${this.$waits.onSetOutputPin}${device.name}`)
          break
        }
      }
    }
  }

  // Idle, the file goes up and Ready to print opens, where Print now asks
  // the plate check like every other print. Mid-print, it goes to the job
  // queue, and with Klipper down it is only uploaded, so the button always
  // does something.
  get uploadPrintsNow (): boolean {
    return this.klippyReady && !this.printerPrinting && !this.printerPaused
  }

  get uploadQueues (): boolean {
    return !this.uploadPrintsNow && this.klippyReady &&
      this.$store.getters['server/componentSupport']('job_queue')
  }

  get uploadTooltip (): string {
    if (this.uploadPrintsNow) return this.$tc('app.general.label.upload_and_print')
    if (this.uploadQueues) return this.$tc('app.general.label.upload_and_queue')
    return this.$tc('app.general.btn.upload')
  }

  async handleUploadAndPrint (file: File) {
    // A model is Slice's to open, not a file for the printer (KAN-2191).
    if (isModelFile(file.name)) {
      EventBus.bus.$emit('model-dropped', [file])
      return
    }
    const waiting = pageWaitsFor()
    if (waiting) {
      EventBus.$emit(`Not sent. ${notOpenYet(waiting)}`, { type: 'warning', timeout: 5000 })
      return
    }
    try {
      await this.uploadAndHandOn(file)
    } catch (error: unknown) {
      consola.error('[FileUpload] file', error)
      EventBus.$emit(`Upload of ${file.name} failed: ${uploadErrorText(error)}`, { type: 'error', timeout: -1 })
    }
  }

  async uploadAndHandOn (file: File) {
    if (this.uploadPrintsNow) {
      // Never Moonraker's print-on-upload: that started the print with no
      // plate check, on a printer that prints upside down onto its plate.
      await this.uploadFile(file, '/', 'gcodes', false)
      EventBus.bus.$emit('job-ready', file.name)
      return
    }

    const queue = this.uploadQueues
    await this.uploadFile(file, '/', 'gcodes', false)

    if (queue && await addToSelectedQueue([file.name], queueOptions(this))) {
      EventBus.$emit(this.$t('app.general.msg.upload_queued', { name: file.name }).toString(), { timeout: 4000 })
    } else {
      EventBus.$emit(this.$t('app.general.msg.upload_saved', { name: file.name }).toString(), { timeout: 4000 })
    }
  }

  /** Saving restarts Klipper: not during a print, nor while it runs a script (the rule updates use). */
  get saveRestartBlocked (): boolean {
    const printer = this.$store.state.printer?.printer
    return printerAtWork(this.printerState, printer?.print_stats?.state ?? '', printer?.idle_timeout?.state ?? '')
  }

  saveConfigAndRestart (force = false) {
    if (this.saveRestartBlocked) {
      EventBus.bus.$emit('flashMessage', { text: 'Not while the printer is busy. Save when it has finished.', type: 'warning', open: true, timeout: 15000 })
      return
    }
    // Save and restart: Always (Settings › Files and editor) restarts without the list.
    if (!force && this.$store.state.config.uiSettings.editor.saveAndRestart !== 'always') {
      const confirmOnSaveConfigAndRestart = this.$store.state.config.uiSettings.general.confirmOnSaveConfigAndRestart

      if (confirmOnSaveConfigAndRestart) {
        this.pendingChangesDialogOpen = true

        return
      }
    }

    this.sendGcode('SAVE_CONFIG', this.$waits.onSaveConfig)
  }
}
</script>

<style lang="scss">
  // The top bar's icon button: one box for every icon in it. Not scoped, since
  // Quick actions renders its own button from another component.
  .app-header__icon {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border-radius: 12px;
    color: var(--m3d-text-muted);

    &:hover {
      background: var(--m3d-hover);
      color: var(--m3d-text);
    }
  }

  // A sheet's scrim must not cover the top bar's buttons: the sheet rises from the bottom, so the two never overlap.
  .v-application:has(.v-bottom-sheet.v-dialog--active) .v-app-bar.app-header,
  body:has(.v-bottom-sheet.v-dialog--active) .v-app-bar.app-header {
    z-index: 202 !important;
  }

  // "This one, here" (KAN-13515): a still outline, which pulses only where motion is welcome.
  .app-header .app-header__estop--point {
    outline: 3px solid #ffd60a;
    outline-offset: 1px;
  }

  @media (prefers-reduced-motion: no-preference) {
    .app-header .app-header__estop--point {
      animation: app-header-estop-point 0.5s ease-in-out 4 alternate;
    }
  }

  @keyframes app-header-estop-point {
    to { outline-offset: 5px; }
  }

  // Nothing may cover STOP or take its first press (KAN-12698). Only while STOP is in the bar does the bar stand above
  // every dialog and hand-made panel; a page without it keeps its dialogs, titles and close buttons, on top.
  body:has(.v-dialog--active, .sshare, .sacct, .lpp) .v-app-bar.app-header:has(.app-header__stop) {
    z-index: 3001 !important;
  }

  // Under one, only STOP is live in the bar; a press elsewhere still goes to the scrim, as before.
  body:has(.v-dialog--active:not(.v-bottom-sheet), .sshare, .sacct, .lpp) .v-app-bar.app-header:has(.app-header__stop) {
    pointer-events: none;

    .app-header__stop {
      pointer-events: auto;
    }
  }

  body:has(.app-header .app-header__stop) {
    .v-dialog__content:not(:has(> .v-bottom-sheet)) {
      top: var(--muon-bar-height, 64px);
      height: calc(100% - var(--muon-bar-height, 64px));
    }

    .v-dialog--fullscreen {
      top: var(--muon-bar-height, 64px) !important;
      height: calc(100% - var(--muon-bar-height, 64px)) !important;
    }

    .sshare,
    .sacct,
    .lpp {
      top: var(--muon-bar-height, 64px);
    }
  }
</style>

<style lang="scss" scoped>
  // Where MUON3D and the product's name do not both fit, one stands alone: SuiteSelector.vue's --suite-narrow-* say which.
  // At 13px CONTROL, the widest name, is no wider than MUON3D at its 15px, so the bar fits either way.
  @mixin narrow-lockup {
    :deep(.suite__rule) {
      display: none;
    }

    :deep(.suite__mark) {
      display: var(--suite-narrow-mark);
    }

    :deep(.suite__product) {
      display: var(--suite-narrow-product);
      font-size: 13px;
    }
  }

  .app-header {
    border-bottom: 1px solid var(--m3d-border) !important;
    // Opaque on every page, the banner's too: one colour for every Muon3D product's header (KAN-13411).
    background-color: var(--m3d-bg) !important;
    // The bar's ground reaches the top edge; its content starts below the safe area (muon3d-frame.scss).
    height: var(--muon-bar-height) !important;
    padding-top: var(--muon-safe-top) !important;

    :deep(.v-toolbar__content) {
      gap: 12px;
      padding: 0 20px;
    }

    :deep(.v-toolbar__extension) {
      flex: 1 1 auto;
      align-items: center;
      justify-content: center;
      padding: 0;
      border-top: 1px solid var(--m3d-border);
    }
  }

  .app-header--phone :deep(.v-toolbar__content) {
    gap: 6px;
    padding: 0 8px 0 10px;
  }

  // A phone's bar: the signed-out Sign in + ⋯ account items widened the actions
  // past what the wordmark can sit beside, so every item steps down a size
  // (the wordmark itself keeps its 18px).
  .app-header--phone {
    .app-header__actions {
      gap: 2px;

      :deep(.v-btn.v-btn--fab.v-size--small),
      :deep(.v-btn.v-btn--icon) {
        width: 36px !important;
        min-width: 36px !important;
        height: 36px !important;
      }

      :deep(.muon-account__more) {
        width: 32px;
        height: 32px;
      }
    }

    .app-header__icon {
      width: 36px;
      height: 36px;
    }
  }

  .app-header--suite.app-header--phone {
    :deep(.v-toolbar__content) {
      gap: 2px;
      padding: 0 8px 0 12px;
    }

    // Keep a hit target for the printer even when its name cannot fit.
    :deep(.printer-switch--phone) {
      min-width: 36px;
    }

    :deep(.printer-switch--phone .printer-switch__button) {
      overflow: hidden;
    }

    .app-header__actions {
      gap: 2px;
    }

    .app-header__icon,
    .app-header__actions :deep(.muon-notices__bell) {
      width: 36px;
      min-width: 36px;
    }
  }

  @media (max-width: 384px) {
    .app-header--suite.app-header--phone:not(.app-header--printer):has(.muon-account__sign-in, .app-header__stop) {
      :deep(.v-toolbar__content) {
        gap: 0;
        padding-inline: 4px;
      }

      .app-header__actions {
        gap: 0;
      }

      :deep(.muon-account__sign-in.v-btn.v-size--small) {
        min-width: 0;
        padding-inline: 4px;
      }
    }

    // Account can keep a printer open behind it. Leave space for STOP.
    .app-header--suite.app-header--phone:not(.app-header--printer):has(.app-header__stop) {
      :deep(.suite__rule),
      :deep(.suite__chevron) {
        margin-inline: 2px;
      }

      .app-header__icon,
      .app-header__actions :deep(.muon-notices__bell) {
        width: 28px;
        min-width: 28px;
      }

      .app-header__actions :deep(.muon-account__avatar) {
        width: 32px;
      }
    }
  }

  // Signed out, with no STOP beside it: Sign in + the ⋯ menu must stay on screen at a
  // phone's usual 390-430 px even where the display font renders wider (KAN-7901 2.8).
  @media (max-width: 440px) {
    .app-header--suite.app-header--phone:not(.app-header--printer):has(.muon-account__sign-in):not(:has(.app-header__stop)) {
      :deep(.v-toolbar__content) {
        gap: 0;
        padding-inline: 4px;
      }

      .app-header__actions {
        gap: 0;
      }

      :deep(.muon-account__sign-in.v-btn.v-size--small) {
        min-width: 0;
        padding-inline: 4px;
      }

      :deep(.muon-account__more) {
        width: 30px;
      }
    }
  }

  @media (320px < width < 360px) {
    .app-header--suite.app-header--phone:not(.app-header--printer):has(.muon-account__sign-in, .muon-account__avatar, .app-header__stop) {
      // MUON3D, where it is the one that stands alone (below), shrinks between the full-size and compact breakpoints;
      // the product's name stays 13px.
      --suite-narrow-mark-size: calc(12vw - 28.2px);

      :deep(.suite__mark) {
        font-size: var(--suite-narrow-mark-size);
      }
    }
  }

  @media (max-width: 379px) {
    // KAN-9262: Krona One caps are wide: MUON3D and CONTROL do not both fit below 380 px.
    .app-header--suite.app-header--phone:not(.app-header--printer) {
      @include narrow-lockup;
    }
  }

  @media (max-width: 399px) {
    // KAN-9262: with Sign-in beside them they do not both fit below 400 px; the avatar is smaller, so signed in they do.
    .app-header--suite.app-header--phone:not(.app-header--printer):has(.muon-account__sign-in) {
      @include narrow-lockup;
    }
  }

  // A page whose stop is in a menu goes to one name at the same width as a page with the octagon (KAN-13411).
  @media (max-width: 420px) {
    .app-header--suite.app-header--phone:not(.app-header--printer):has(.app-header__stop) {
      @include narrow-lockup;
    }
  }

  @media (max-width: 420px) {
    .app-header--suite.app-header--phone.app-header--printer {
      :deep(.v-toolbar__content) {
        padding-inline: 4px;
      }

      @include narrow-lockup;
    }
  }

  // The gaps are what gives way first beside a printer's name; the buttons keep the size they have on every phone.
  @media (max-width: 360px) {
    .app-header--suite.app-header--phone.app-header--printer {
      :deep(.v-toolbar__content),
      .app-header__actions {
        gap: 0;
      }

      :deep(.suite__chevron) {
        margin-left: 2px;
      }
    }
  }

  .app-header__brand {
    display: flex;
    flex: none;

    // One lock-up: MUON3D and Control share a baseline (CONTROL a little smaller, KAN-9443).
    // The box hugs the text and the bar centres it, in line with the nav and the search.
    align-items: baseline;
    align-self: center;
    padding-right: 8px;
    color: var(--m3d-text) !important;
    text-decoration: none;

    // Harry (KAN-7798): text colour, 18px, no tracking. The extra .app-header keeps the
    // glass look's html[data-m3d-style=glass] .muon-wordmark (muted, .75rem, .24em) from ever winning.
    .app-header & .muon-wordmark {
      color: var(--m3d-text);
      font-size: 18px;
      letter-spacing: normal;
    }
  }

  // The line between MUON3D and the product, as in the suite lock-up (SuiteSelector.vue).
  .app-header__brand-rule {
    flex: none;
    width: 1.5px;
    height: 13.9px;
    margin: 0 10px 0 11px;
    background: var(--m3d-text-muted);
    opacity: 0.55;
  }

  .app-header__product {
    // KAN-9262: CONTROL in caps, in the MUON3D brand font, accent teal.
    color: var(--m3d-accent-text);
    font-family: var(--m3d-font-display);
    text-transform: uppercase;
    font-size: 16px; // KAN-9443: a little smaller than MUON3D (18px), on its baseline; the suite lock-up's size (KAN-13411)
    letter-spacing: normal;
    line-height: 1;
    white-space: nowrap;
  }

  .app-header__brand--grow {
    flex: 1 1 0;
    min-width: 0;

    // A phone's bar has no room for both beside five icons: the product's name alone, as in the suite lock-up (KAN-13411).
    .app-header__brand-rule,
    .muon-wordmark {
      display: none;
    }
  }

  .app-header__upload {
    display: none;
  }

  .app-header__cmd,
  .app-header :deep(.app-header__control-radius) {
    border-radius: 12px;
  }

  // Search or run a command: a box in the middle, a button when narrow.
  .app-header__cmd {
    display: flex;
    flex: 0 1 380px;
    align-items: center;
    gap: 10px;
    min-width: 40px;
    height: 40px;
    margin: 0 auto;
    padding: 0 8px 0 14px;
    background: var(--m3d-surface);
    color: var(--m3d-text-subtle);
    font-size: 14px;
    text-align: left;

    &:hover {
      color: var(--m3d-text-muted);
      box-shadow: inset 0 0 0 1px var(--m3d-border-strong);
    }
  }

  .app-header__cmd-text {
    flex: 1 1 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .app-header__cmd-keys {
    flex: none;
  }

  @media (max-width: 1199px) {
    .app-header__cmd {
      flex: none;
      justify-content: center;
      width: 40px;
      padding: 0;
      background: transparent;
      color: var(--m3d-text-muted);
    }

    .app-header__cmd-text,
    .app-header__cmd-keys {
      display: none;
    }
  }

  .app-header__places {
    display: flex;
    flex: 0 1 auto;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }

  .app-header__place {
    overflow: hidden;
    padding: 6px 12px;
    border-radius: 999px;
    color: var(--m3d-text-muted) !important;
    font-size: 15px;
    font-weight: 600;
    text-decoration: none;
    text-overflow: ellipsis;
    white-space: nowrap;

    &[href]:hover {
      background: var(--m3d-hover);
      color: var(--m3d-text) !important;
    }
  }

  .app-header__place--on {
    color: var(--m3d-text) !important;
    font-size: 17px;
  }

  /* Every icon action is the same 40 px square, 4 px apart on a phone and one 8 px gap on wider bars (KAN-9263). */
  .app-header__actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;

    :deep(.v-btn.v-btn--fab.v-size--small),
    :deep(.v-btn.v-btn--icon) {
      width: 40px !important;
      min-width: 40px !important;
      height: 40px !important;
      margin: 0 !important;
      border-radius: 12px !important;
      background-color: transparent !important;
      box-shadow: none !important;
    }

    :deep(.v-btn.v-btn--fab.v-size--small .v-icon),
    :deep(.v-btn.v-btn--icon .v-icon) {
      color: var(--m3d-text-muted);
    }

    :deep(.v-btn.v-btn--fab.v-size--small:hover),
    :deep(.v-btn.v-btn--icon:hover) {
      background-color: var(--m3d-hover) !important;

      .v-icon {
        color: var(--m3d-text);
      }
    }

    :deep(.mr-1) {
      margin-right: 0 !important;
    }

    // On a phone the bar is tight and sets its own gaps (below), so this is for wider bars.
    @media (min-width: 600px) {
      gap: 8px;

      // The sign-in pill's edge is its ink, so give it the avatar's 4 px.
      :deep(.muon-account__sign-in) {
        margin-left: 4px;
      }
    }

    :deep(> div) {
      display: flex;
      align-items: center;
    }
  }

  // The emergency stop stays at the right edge of the screen whatever else is in the bar, and
  // however wide it is (KAN-12783, KAN-13126).
  .app-header :deep(.app-header__stop) {
    position: absolute;
    right: 16px;
    z-index: 2;
    transition-property: background-color;
  }

  .app-header.app-header--phone :deep(.app-header__stop) {
    right: 4px;
  }

  // Signed out it is the account menu's own button: finger-sized, whatever the narrow bar does to that.
  .app-header :deep(.muon-account__more.app-header__stop) {
    width: 44px !important;
    height: 44px !important;
  }

  // Nothing in the bar may widen the page: a phone's browser widens its layout to fit, the fixed bar widens with that,
  // and STOP stays off the screen. So the bar is never wider than the screen, and clips what does not fit.
  .app-header {
    max-width: 100vw;
  }

  // Never overflow-x: clip here: Safari 27 cuts at the bottom as well, and the product menu, which hangs out of the bar, isn't
  // drawn (KAN-14822). What is cut at the sides doesn't widen the page either: the bar has contain: layout.
  .app-header {
    contain: layout;
  }

  .app-header :deep(.v-toolbar__content) {
    clip-path: inset(-100vh 0);
  }

  .app-header:has(.app-header__stop) :deep(.v-toolbar__content) {
    padding-right: 72px;
  }

  .app-header.app-header--phone:has(.app-header__stop) :deep(.v-toolbar__content) {
    // Over the narrow-phone rules above, which set both sides at once: STOP's place is never given away.
    padding-right: 54px !important;
  }

  // Where the stop carries its words (HeaderStop.vue) it needs their room too.
  @media (min-width: 1264px) {
    .app-header:not(.app-header--phone):has(.header-stop) :deep(.v-toolbar__content) {
      padding-right: 186px;
    }
  }

  // The octagon stands only beside the printer's name, so the name keeps room for its first letters (KAN-13215).
  .app-header.app-header--phone:has(.header-stop) :deep(.printer-switch--phone) {
    min-width: 96px;
  }

  // On a phone only the names give way, so that every button beside STOP stays pressable (KAN-12783): the printer's
  // name takes what is left, down to its own least width, and then the title shrinks to an ellipsis, down to the
  // switch's arrow. The buttons never shrink.
  .app-header.app-header--phone:has(.app-header__stop) {
    :deep(.suite-switcher) {
      flex: 0 1 auto;
      min-width: 32px;
    }

    :deep(.suite) {
      max-width: 100%;
      min-width: 32px;
    }

    :deep(.suite__lockup),
    :deep(.suite__mark),
    :deep(.suite__product) {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    :deep(.suite__chevron) {
      flex: none;
    }

    .app-header__actions,
    .app-header__actions :deep(> *) {
      flex: none;
    }

    .app-header__brand--grow {
      overflow: hidden;
    }
  }

  @media (max-width: 420px) {
    // The printer's picture and the start of its name: less than on a wider phone, so that the one name of the lock-up,
    // which gives way last, is drawn whole from 320 px (KAN-13411).
    .app-header--suite.app-header--phone:has(.header-stop) :deep(.printer-switch--phone) {
      min-width: 80px;
    }

    // Every button takes a press over 44 px of height, whatever height it is drawn at.
    .app-header--suite.app-header--phone:has(.app-header__stop) {
      .app-header__icon,
      :deep(.suite),
      :deep(.quick-actions__btn),
      :deep(.muon-notices__bell),
      :deep(.muon-account__avatar),
      :deep(.muon-account__sign-in) {
        position: relative;
      }

      .app-header__icon::after,
      :deep(.suite::after),
      :deep(.quick-actions__btn::after),
      :deep(.muon-notices__bell::after),
      :deep(.muon-account__avatar::after),
      :deep(.muon-account__sign-in::after) {
        content: '';
        position: absolute;
        inset: calc(50% - 22px) 0;
      }
    }
  }

  // Below 960 px the computer's bar has no room for the name beside every button: the switch keeps its arrow (KAN-12783).
  @media (max-width: 959px) {
    .app-header:not(.app-header--phone) {
      :deep(.suite__lockup) {
        display: none;
      }

      :deep(.suite__chevron) {
        margin-left: 0;
        opacity: .8; // without the name it is the only sign of the switch, also where nothing hovers
      }
    }
  }

  // A page with no printer has room for it: both from 768 px, one alone below that (KAN-13411).
  @media (width >= 768px) and (width < 960px) {
    .app-header:not(.app-header--phone):not(.app-header--printer) :deep(.suite__lockup) {
      display: inline-flex;
    }
  }

  @media (width >= 600px) and (width < 768px) {
    .app-header:not(.app-header--phone):not(.app-header--printer) {
      :deep(.suite__lockup) {
        display: inline-flex;
      }

      @include narrow-lockup;
    }
  }

  // Below 700 px its buttons sit closer too.
  @media (max-width: 699px) {
    .app-header:not(.app-header--phone) {
      :deep(.v-toolbar__content) {
        gap: 4px;
        padding-left: 8px;
      }

      .app-header__actions {
        gap: 2px;
      }
    }
  }

  // Narrower windows keep every control at full size: the printer switch
  // gives up width first (its status line has its own ellipsis), then the
  // wordmark goes, as the rail's first icon opens every printer too.
  @media (max-width: 1023px) {
    .app-header :deep(.printer-switch__button) {
      min-width: 0 !important;
    }
  }

  @media (max-width: 899px) {
    .app-header:not(.app-header--phone) .app-header__brand {
      display: none;
    }
  }
</style>
