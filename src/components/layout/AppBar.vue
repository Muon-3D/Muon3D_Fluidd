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

    <!-- A phone: the printer you're on, its alerts, and STOP. -->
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
        <notices-bell :printer="printerNotices" />
        <router-link
          v-if="!v3 && !printerFrame && !onLibrary"
          to="/library"
          class="app-header__icon"
          aria-label="Library"
          data-tid="header-library"
        >
          <frame-icon name="library" />
        </router-link>
        <cloud-account-menu v-if="!printerFrame" />
      </div>

      <button
        v-if="showEstop"
        type="button"
        class="app-header__estop app-header__estop--small"
        :disabled="!estopReady"
        :aria-label="$tc('app.general.tooltip.estop')"
        data-tid="estop"
        @click="emergencyStop()"
      >
        <frame-icon
          name="estop"
          small
        />
        STOP
      </button>
    </template>

    <!-- A computer: where you are, what the printer is doing, how to stop it. -->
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
        <span
          class="app-header__product"
          data-tid="header-product"
        >Control</span>
      </router-link>

      <printer-switch-button v-if="printerFrame" />
      <!-- No printer chosen: the places that need none, so the Library is one click from home. -->
      <nav
        v-else-if="!v3"
        class="app-header__places"
        aria-label="Muon3D"
        data-tid="header-places"
      >
        <router-link
          v-for="place in shownPlaces"
          :key="place.to"
          :to="place.to"
          class="app-header__place"
          :class="{ 'app-header__place--on': place.on }"
          :aria-current="place.on ? (place.to === $route.path ? 'page' : 'true') : undefined"
          :data-tid="`header-place-${place.id}`"
        >
          {{ place.name }}
        </router-link>
        <span
          v-if="!places.some(place => place.on)"
          class="app-header__place app-header__place--on"
        >{{ placeName }}</span>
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
          :disabled="printerPrinting || printerPaused"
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

        <notices-bell :printer="printerNotices" />

        <cloud-account-menu />
      </div>

      <template v-if="showEstop">
        <span class="app-header__rule" />
        <v-tooltip bottom>
          <template #activator="{ on, attrs }">
            <button
              type="button"
              class="app-header__estop"
              :disabled="!estopReady"
              :aria-label="$tc('app.general.tooltip.estop')"
              data-tid="estop"
              v-bind="attrs"
              v-on="on"
              @click="emergencyStop()"
            >
              <frame-icon
                name="estop"
                small
              />
              E-STOP
            </button>
          </template>
          <span>
            {{ $t('app.general.tooltip.estop') }}
            <template v-if="enableKeyboardShortcuts">
              <br>
              <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>e</kbd>
            </template>
          </span>
        </v-tooltip>
      </template>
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
import { controlHomeV3, searchLabel } from '@/services/flags'
import { activeSlug } from '@/services/printer-pages'
import CloudAccountMenu from '@/components/muon-cloud/CloudAccountMenu.vue'
import NoticesBell from '@/components/muon-cloud/NoticesBell.vue'
import { Component, Mixins } from 'vue-property-decorator'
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
import { EventBus } from '@/eventBus'
import { isModelFile } from '@/services/jobs/model'
import { MODEL_ACCEPT } from '@/services/slicer-bridge/handover'
import type { OutputPin } from '@/store/printer/types'
import type { Device } from '@/store/power/types'

/**
 * The header answers three questions in order: where am I (Muon3D, the
 * printer), what is this printer doing (its status, beside its name), and
 * how do I stop it (E-STOP, alone at the far end). On a page with no
 * printer it names the page instead and has no E-STOP.
 */
@Component({
  components: {
    CloudAccountMenu,
    NoticesBell,
    PendingChangesDialog,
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
   * Always in the bar on a printer: it is greyed, never gone, while the printer cannot be reached.
   * Account is a top-level page with no printer frame, but a printer open behind it can still be stopped.
   */
  get showEstop (): boolean {
    return (!this.sectionContext.foreign && this.printerFrame) || this.accountOverPrinter === true
  }

  /** Account (always top-level) with a printer open. */
  get accountOverPrinter (): boolean {
    return !!this.$route?.name?.startsWith('Account') && !!activeSlug()
  }

  get estopReady (): boolean {
    return this.authenticated && this.socketConnected && this.klippyReady
  }

  /** The one notification icon carries this printer's warnings and notifications too. */
  get printerNotices (): boolean {
    return !this.sectionContext.foreign && this.authenticated && this.socketConnected
  }

  /** Quick actions are on every printer's bar; each says why it cannot run when it cannot. */
  get showQuickActions (): boolean {
    return !this.sectionContext.foreign && this.printerFrame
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

  get onLibrary (): boolean {
    return this.$route.name?.startsWith('Library') ?? false
  }

  /** Where you can go without choosing a printer. */
  get places (): Array<{ id: string, name: string, to: string, on: boolean }> {
    return [
      { id: 'printers', name: 'Printers', to: '/', on: this.$route.path === '/' },
      { id: 'library', name: 'Library', to: '/library', on: this.onLibrary }
    ]
  }

  /** On All printers the brand already goes there: the page does not title itself in the bar (KAN-7798). */
  get shownPlaces () {
    return this.places.filter(place => !(place.id === 'printers' && place.on))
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

    if (queue) {
      await SocketActions.serverJobQueuePostJob([file.name])
      EventBus.$emit(this.$t('app.general.msg.upload_queued', { name: file.name }).toString(), { timeout: 4000 })
    } else {
      EventBus.$emit(this.$t('app.general.msg.upload_saved', { name: file.name }).toString(), { timeout: 4000 })
    }
  }

  saveConfigAndRestart (force = false) {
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

  // A sheet's scrim must not cover STOP: while one is open on a phone, the
  // top bar stands above the scrim. The sheet rises from the bottom, so the
  // two never overlap.
  .v-application:has(.v-bottom-sheet.v-dialog--active) .v-app-bar.app-header,
  body:has(.v-bottom-sheet.v-dialog--active) .v-app-bar.app-header {
    z-index: 202 !important;
  }
</style>

<style lang="scss" scoped>
  .app-header {
    border-bottom: 1px solid var(--m3d-border) !important;
    background-color: var(--m3d-bg) !important;

    .muon-shell--banner & {
      background-color: color-mix(in srgb, var(--m3d-bg) 65%, transparent) !important;
    }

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
    .app-header--suite.app-header--phone:not(.app-header--printer):has(.muon-account__sign-in, .app-header__estop--small) {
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
    .app-header--suite.app-header--phone:not(.app-header--printer):has(.app-header__estop--small) {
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

      .app-header__estop--small {
        gap: 4px;
        padding-inline: 4px;
      }
    }
  }

  // Signed out, with no STOP beside it: Sign in + the ⋯ menu must stay on screen at a
  // phone's usual 390-430 px even where the display font renders wider (KAN-7901 2.8).
  @media (max-width: 440px) {
    .app-header--suite.app-header--phone:not(.app-header--printer):has(.muon-account__sign-in):not(:has(.app-header__estop--small)) {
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
    .app-header--suite.app-header--phone:not(.app-header--printer):has(.muon-account__sign-in, .muon-account__avatar, .app-header__estop--small) {
      // MUON3D shrinks between the full-size and compact breakpoints; CONTROL is hidden here (below), as its Krona One caps are too wide.
      --suite-narrow-mark-size: calc(12vw - 28.2px);

      :deep(.suite__mark) {
        font-size: var(--suite-narrow-mark-size);
      }
    }
  }

  @media (max-width: 379px) {
    // KAN-9262: CONTROL in Krona One caps is wide: signed in, the avatar, bell and toggle leave it no room below 380 px.
    .app-header--suite.app-header--phone:not(.app-header--printer) {
      :deep(.suite__rule),
      :deep(.suite__product) {
        display: none;
      }
    }
  }

  @media (max-width: 399px) {
    // KAN-9262: CONTROL in Krona One caps is wide. With Sign-in beside it the lock-up is MUON3D alone; the avatar is smaller, so signed in it fits.
    .app-header--suite.app-header--phone:not(.app-header--printer):has(.muon-account__sign-in) {
      :deep(.suite__rule),
      :deep(.suite__product) {
        display: none;
      }
    }
  }

  @media (max-width: 420px) {
    .app-header--suite.app-header--phone.app-header--printer {
      :deep(.v-toolbar__content) {
        padding-inline: 4px;
      }

      :deep(.suite__rule),
      :deep(.suite__product) {
        display: none;
      }

      .app-header__estop--small {
        gap: 4px;
        padding-inline: 6px;
      }
    }
  }

  @media (max-width: 340px) {
    .app-header--suite.app-header--phone.app-header--printer {
      :deep(.suite__chevron) {
        margin-left: 4px;
      }

      :deep(.printer-switch--phone) {
        min-width: 32px;
      }

      .app-header__actions :deep(.quick-actions__btn) {
        width: 36px;
        min-width: 36px;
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

  .app-header__product {
    // KAN-9262: CONTROL in caps, in the MUON3D brand font, accent teal.
    color: var(--m3d-accent-text);
    font-family: var(--m3d-font-display);
    text-transform: uppercase;
    font-size: 15px; // KAN-9443: a little smaller than MUON3D (18px), on its baseline
    letter-spacing: normal;
    line-height: 1;
    margin-left: 8px;
    white-space: nowrap;
  }

  .app-header__brand--grow {
    flex: 1 1 0;
    min-width: 0;

    // A phone's bar has no room for both beside five icons: MUON3D alone, at 18px.
    .app-header__product {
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

  // Search or run a command: a box left-aligned after the lock-up (storyboard 2.1:
  // the suite ends at 246.8 and the box starts at 264.8 in the 1280 frame, an 18px
  // gap), a button when narrow. The actions take the auto margin instead.
  .app-header__cmd {
    display: flex;
    flex: 0 1 380px;
    align-items: center;
    gap: 10px;
    min-width: 40px;
    height: 40px;
    // The toolbar's 12px gap plus these 6px is the storyboard's 18px.
    margin-left: 6px;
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
    // Storyboard 2.1: the Ctrl K chip is 16px tall with 11px text (500/16px mono,
    // 6px radius, 0 5px padding); the global kbd rules would make it ~23px.
    flex: none;
    display: inline-flex;
    align-items: center;
    height: 16px;
    padding: 0 5px;
    border: 0 !important;
    border-radius: 6px !important;
    background: var(--m3d-fill, color-mix(in srgb, var(--m3d-text) 12%, transparent)) !important;
    color: inherit !important;
    font-family: var(--m3d-font-mono) !important;
    font-size: 11px;
    font-weight: 500;
    line-height: 16px;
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
    // The search box is left-aligned (2.1), so the actions keep to the right edge.
    margin-left: auto;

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

      // Storyboard 2.1 (1280 frame): Sign in ends at 1202 and the ⋯ button starts
      // at 1220, an 18px gap; in the bar they touched.
      :deep(.muon-account) {
        gap: 18px;
      }
    }

    :deep(> div) {
      display: flex;
      align-items: center;
    }
  }

  .app-header__rule {
    flex: none;
    width: 1px;
    height: 28px;
    background: var(--m3d-border-strong);
  }

  /* E-STOP stands alone: solid red, one line, always in the same place. */
  .app-header__estop {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 8px;
    height: 40px;
    padding: 0 18px 0 14px;
    border-radius: 999px;
    background: var(--m3d-estop, #e0241f);
    color: #fff;
    font-size: 14px;
    font-weight: 700;
    letter-spacing: 0.06em;
    white-space: nowrap;
    transition: background-color var(--m3d-duration-fast) var(--m3d-ease);

    &:hover:not(:disabled) {
      background: color-mix(in srgb, var(--m3d-estop, #e0241f) 86%, #000);
    }

    // Klipper not ready: still the E-STOP, in its place, but a tint.
    &:disabled {
      background: color-mix(in srgb, var(--m3d-estop, #e0241f) 16%, transparent);
      color: var(--m3d-danger);
      cursor: default;
    }

    .frame-icon {
      stroke-width: 2.2;
    }
  }

  .app-header__estop--small {
    height: 36px;
    padding: 0 12px;
    font-size: 12px;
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
