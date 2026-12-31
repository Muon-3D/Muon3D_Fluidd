<template>
  <v-dialog
    v-model="open"
    :loading="loading"
    hide-overlay
    fullscreen
    persistent
    transition="dialog-bottom-transition"
    content-class="config-editor-overlay"
  >
    <v-card
      d-flex
      class="fill-height"
      style="overflow: hidden;"
    >
      <v-toolbar
        dense
        :elevation="6"
        style="z-index: 1"
      >
        <app-btn
          icon
          color=""
          aria-label="Close the file"
          data-tid="files-close"
          @click="emitClose()"
        >
          <v-icon>$close</v-icon>
        </app-btn>
        <v-toolbar-title data-tid="files-editor-title">
          {{ filename }}
          <v-icon
            v-if="readonly"
            small
            class="ml-1"
          >
            $lock
          </v-icon>
          <v-icon
            v-else-if="updatedContent !== lastSavedContent"
            small
            class="ml-1"
          >
            $circle
          </v-icon>
          <span
            v-if="!$vuetify.breakpoint.smAndDown"
            class="text--secondary ml-3 text-body-2"
          >{{ path.split('/').join(' / ') }}</span>
          <span
            v-if="strictGuard && dirty"
            class="warning--text ml-3 text-body-2"
            data-tid="files-unsaved"
          >{{ changed }} {{ changed === 1 ? 'line' : 'lines' }} unsaved</span>
          <span
            v-if="defaultStatus"
            class="text--secondary ml-3 text-body-2"
            data-tid="files-editor-default-status"
          >{{ defaultStatus === 'changed' ? 'Different from its Muon3D default' : 'Yours: there is no default for this file' }}</span>
        </v-toolbar-title>

        <v-spacer />

        <v-toolbar-items>
          <app-btn
            v-if="canResetDefault && !readonly"
            :disabled="!ready"
            data-tid="files-reset-default"
            @click="$emit('reset-default', acceptDefault)"
          >
            Reset to default
          </app-btn>
          <app-btn
            v-if="strictGuard && dirty && !readonly"
            data-tid="files-undo"
            @click="undo"
          >
            <v-icon
              small
              :left="!$vuetify.breakpoint.smAndDown"
            >
              $reset
            </v-icon>
            <span v-if="!$vuetify.breakpoint.smAndDown">Undo changes</span>
          </app-btn>
          <app-btn
            v-if="!$vuetify.breakpoint.smAndDown"
            @click="peripheralsDialogOpen = true"
          >
            <v-icon
              small
              left
            >
              $devices
            </v-icon>
            <span>{{ $t('app.file_system.title.devices') }}</span>
          </app-btn>
          <app-btn
            v-if="!useTextOnlyEditor"
            @click="handleCommandPalette"
          >
            <v-icon
              small
              :left="!$vuetify.breakpoint.smAndDown"
            >
              $consoleLine
            </v-icon>
            <span v-if="!$vuetify.breakpoint.smAndDown">{{ $t('app.file_system.title.command_palette') }}</span>
          </app-btn>
          <app-btn
            v-if="!printerPrinting && configMap.link"
            :href="configMap.link"
            target="_blank"
          >
            <v-icon
              small
              :left="!$vuetify.breakpoint.smAndDown"
            >
              $help
            </v-icon>
            <span v-if="!$vuetify.breakpoint.smAndDown">{{ $t('app.general.btn.config_reference') }}</span>
          </app-btn>
          <app-btn
            v-if="canSaveAndRestart"
            :disabled="!ready || resetting"
            :aria-label="$t('app.general.btn.save_restart')"
            data-tid="files-save-restart"
            @click="saveAndRestart"
          >
            <v-icon
              small
              :left="!$vuetify.breakpoint.smAndDown"
            >
              $restart
            </v-icon>
            <span v-if="!$vuetify.breakpoint.smAndDown">{{ $t('app.general.btn.save_restart') }}</span>
          </app-btn>
          <app-btn
            v-if="canReset"
            :disabled="!ready || resetting || !!resetBlocked"
            :title="resetBlocked || undefined"
            aria-label="Reset to defaults"
            data-tid="files-reset-defaults"
            @click="resetToDefaults"
          >
            <v-icon
              small
              :left="!$vuetify.breakpoint.smAndDown"
            >
              $reset
            </v-icon>
            <span v-if="!$vuetify.breakpoint.smAndDown">Reset to defaults</span>
          </app-btn>
          <app-btn
            v-if="!readonly"
            :disabled="!ready || resetting"
            :aria-label="$t('app.general.btn.save')"
            data-tid="files-save"
            @click="emitSave(false)"
          >
            <v-icon
              small
              :left="!$vuetify.breakpoint.smAndDown"
            >
              $save
            </v-icon>
            <span v-if="!$vuetify.breakpoint.smAndDown">{{ $t('app.general.btn.save') }}</span>
          </app-btn>
        </v-toolbar-items>
      </v-toolbar>

      <p
        v-if="defaultError"
        role="alert"
        class="px-4 py-2 mb-0 error--text"
        data-tid="files-default-error"
      >
        {{ defaultError }}
      </p>

      <file-editor
        v-if="contents !== undefined && !useTextOnlyEditor"
        ref="editor"
        v-model="updatedContent"
        :path="path"
        :filename="filename"
        :readonly="readonly"
        :code-lens="codeLens"
        :font-size="fontSize"
        :line="line"
        @ready="editorReady = true"
        @save="emitSave(false)"
        @emergency-stop="emergencyStop"
      />

      <file-editor-text-only
        v-if="contents !== undefined && useTextOnlyEditor"
        v-model="updatedContent"
        :filename="filename"
        :readonly="readonly"
        :font-size="fontSize"
        :line="line"
        @ready="editorReady = true"
      />

      <p
        v-if="strictGuard && restartInfo && !readonly"
        class="px-4 py-2 mb-0 text-body-2 text--secondary"
        data-tid="files-restart-note"
      >
        {{ restartInfo }}
      </p>

      <p
        v-if="resetMessage"
        class="px-4 py-2 mb-0 text-body-2"
        :class="resetOk ? 'success--text' : 'error--text'"
        role="status"
        data-tid="files-reset-message"
      >
        {{ resetMessage }}
      </p>

      <peripherals-dialog
        v-if="peripheralsDialogOpen"
        v-model="peripheralsDialogOpen"
      />
    </v-card>
  </v-dialog>
</template>

<script lang="ts">
import { Component, Mixins, Prop, Ref, VModel, Watch } from 'vue-property-decorator'
import '@/icons/more'
import BrowserMixin from '@/mixins/browser'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import MuonGatesMixin from '@/mixins/muon-gates'
import FilesMixin from '@/mixins/files'
import { EventBus } from '@/eventBus'
import { CALIBRATION_FILE, CALIBRATION_ROOT, DEFAULTS_ROOT, RESET_DONE, isCalibrationCfg, resetBlockedReason, resetCalibration, resetConfirmText } from '@/services/files/calibration-reset'
import FileEditor from './FileEditor.vue'
import FileEditorTextOnly from './FileEditorTextOnly.vue'
import isWebAssemblySupported from '@/util/is-web-assembly-supported'
import { changedLines, restartNote } from '@/services/files/model'
import { printerNameParts } from '@/util/printer-name'
import { editorFontPx, saveAndRestartMode, type SaveAndRestart } from '@/services/settings/editor'

@Component({
  components: {
    FileEditor,
    FileEditorTextOnly
  }
})
export default class FileEditorDialog extends Mixins(MuonGatesMixin, BrowserMixin, FilesMixin) {
  @VModel({ type: Boolean })
    open?: boolean

  @Prop({ type: String, required: true })
  readonly root!: string

  @Prop({ type: String, required: true })
  readonly path!: string

  @Prop({ type: String, required: true })
  readonly filename!: string

  @Prop({ type: String, required: true })
  readonly contents!: string

  @Prop({ type: Boolean })
  readonly loading?: boolean

  @Prop({ type: Boolean })
  readonly readonly?: boolean

  /** A line to open at, 1-based. */
  @Prop({ type: Number, default: 0 })
  readonly line!: number

  /** Files' tile: leaving with unsaved changes always asks, and the editor says what's unsaved and what restarting does. */
  @Prop({ type: Boolean })
  readonly strictGuard?: boolean

  @Prop({ type: String, default: '' })
  readonly defaultStatus!: string

  @Prop({ type: String, default: '' })
  readonly defaultError!: string

  @Prop({ type: Boolean, default: false })
  readonly canResetDefault!: boolean

  @Ref('editor')
  readonly editor?: FileEditor

  updatedContent: string | null = null
  lastSavedContent: string | null = null
  editorReady = false
  peripheralsDialogOpen = false

  get ready () {
    return (
      !this.loading &&
      this.editorReady &&
      !this.isUploading
    )
  }

  @Watch('ready')
  onReady (value: boolean) {
    if (value) {
      this.editor?.focus()
    }
  }

  resetting = false
  resetMessage = ''
  resetOk = false

  /** Only the printer's owner or admin (the printer's own `protection: allowed`, as Settings uses), and only for calibration.cfg. */
  get canReset (): boolean {
    return !this.readonly && this.canManageAccess === true && isCalibrationCfg(this.root, this.path, this.filename)
  }

  get resetBlocked (): string {
    return resetBlockedReason({
      printing: this.printerPrinting || this.printerPaused,
      savePending: this.$store.state.printer.printer.configfile?.save_config_pending === true,
      // Reaching the printer through the muon-link gateway (a cloud printer), not on its own network.
      away: isManagedApiUrl(this.$store.state.config.apiUrl as string | null | undefined),
      uploading: this.isUploading
    })
  }

  /** Why Reset may not run now, from the whole gate; '' when it may. */
  get resetRefusal (): string {
    if (!this.canReset) return "Reset to defaults isn't available for this file."
    return this.resetBlocked
  }

  async resetToDefaults () {
    if (this.resetting) return
    const refused = this.resetRefusal
    if (refused) { this.resetMessage = refused; this.resetOk = false; return }
    const ok = await this.$confirm(
      resetConfirmText(this.dirty),
      { title: 'Reset calibration to the factory defaults?', buttonTrueText: 'Reset', buttonFalseText: 'Cancel', danger: true }
    )
    if (!ok) return
    // Printing, a pending save or the role may have changed while the dialog was open.
    const nowRefused = this.resetRefusal
    if (nowRefused) { this.resetMessage = nowRefused; this.resetOk = false; return }
    this.resetting = true
    this.resetMessage = ''
    try {
      const result = await resetCalibration({
        read: async () => (await this.getFile<string>(CALIBRATION_FILE, DEFAULTS_ROOT, 0, { responseType: 'text', transformResponse: [(v: unknown) => v] })).data,
        write: (contents: string) => this.uploadFile(new File([contents], CALIBRATION_FILE), '', CALIBRATION_ROOT, false)
      })
      this.resetOk = result.ok
      if (result.ok) {
        this.updatedContent = result.contents
        this.lastSavedContent = result.contents
        this.resetMessage = this.canSaveAndRestart ? `${RESET_DONE} Save and restart in the toolbar does it.` : RESET_DONE
        EventBus.$emit(this.resetMessage, { type: 'success', timeout: 6000 })
      } else {
        this.resetMessage = result.message
      }
    } finally {
      this.resetting = false
    }
  }

  get isWebAssemblySupported () {
    return isWebAssemblySupported()
  }

  get useTextOnlyEditor () {
    return this.isMobileUserAgent || !this.isWebAssemblySupported
  }

  get isUploading (): boolean {
    return this.$store.state.files.uploads.length > 0
  }

  get configMap () {
    return this.$store.getters['server/getConfigMapByFilename'](this.filename)
  }

  get codeLens () {
    return this.$store.state.config.uiSettings.editor.codeLens
  }

  get fontSize (): number {
    return editorFontPx(this.$store.state.config.uiSettings.editor.textSize)
  }

  // Settings › Files and editor › Save and restart: Ask, Always or Never.
  get saveAndRestartMode (): SaveAndRestart {
    return saveAndRestartMode(this.$store.state.config.uiSettings.editor.saveAndRestart)
  }

  // Only someone who may write the file, and only for a file a service reads.
  get canSaveAndRestart (): boolean {
    return !this.readonly && !this.printerPrinting && !!this.configMap?.serviceSupported && this.saveAndRestartMode !== 'never'
  }

  async saveAndRestart () {
    if (!this.canSaveAndRestart) return
    if (this.saveAndRestartMode === 'ask') {
      const service = String(this.configMap.service)
      const lines = this.changed
      const what = lines > 0 ? `${lines} ${lines === 1 ? 'line changes' : 'lines change'} in ${this.filename}.` : `${this.filename} has no changes to write.`
      const ok = await this.$confirm(
        `${what} ${this.restartInfo}`.trim(),
        { title: `Save and restart ${service}?`, buttonTrueText: 'Save and restart', buttonFalseText: 'Cancel' }
      )
      if (!ok) return
    }
    this.emitSave(true)
  }

  created () {
    this.updatedContent = this.contents
    this.lastSavedContent = this.contents
  }

  mounted () {
    window.addEventListener('beforeunload', this.handleBeforeUnload)
  }

  beforeDestroy () {
    window.removeEventListener('beforeunload', this.handleBeforeUnload)
    this.$emit('dirty', false)
  }

  get dirty (): boolean {
    return this.updatedContent !== this.lastSavedContent
  }

  get changed (): number {
    return changedLines(this.lastSavedContent ?? '', this.updatedContent ?? '')
  }

  get restartInfo (): string {
    const service = this.configMap?.serviceSupported && this.configMap?.service ? this.configMap.service as string : null
    const name = printerNameParts(this.$store.getters['config/getDisplayName'] as string).name
    return restartNote(service, name, this.printerPrinting || this.printerPaused)
  }

  @Watch('dirty', { immediate: true })
  onDirty (value: boolean) {
    this.$emit('dirty', value)
  }

  undo () {
    this.updatedContent = this.lastSavedContent
  }

  acceptDefault (contents: string) {
    this.updatedContent = contents
    this.lastSavedContent = contents
  }

  // The setting asks before the X drops edits; leaving the page or the site always asks in Files.
  get showDirtyEditorWarning () {
    return this.$store.state.config.uiSettings.editor.confirmDirtyEditorClose && this.dirty
  }

  async emitClose () {
    const result = (
      !this.showDirtyEditorWarning ||
      await this.$confirm(
        this.$tc('app.general.simple_form.msg.unsaved_changes'),
        { title: this.$tc('app.general.label.unsaved_changes'), color: 'card-heading', icon: '$error' }
      )
    )

    if (result) {
      this.open = false
    }
  }

  handleBeforeUnload (event: Event) {
    if (this.strictGuard ? this.dirty : this.showDirtyEditorWarning) {
      event.preventDefault() // show browser-native "Leave site?" modal
      return ((event || window.event).returnValue = true) // fallback
    }
  }

  emitSave (restart: boolean) {
    if (this.resetting) return
    if (this.editorReady) {
      if (this.configMap.serviceSupported && restart) {
        this.$emit('save', this.updatedContent, this.configMap.service)
        this.open = false
      } else {
        this.$emit('save', this.updatedContent)
      }

      this.lastSavedContent = this.updatedContent
    }
  }

  handleCommandPalette () {
    this.editor?.showCommandPalette()
  }
}
</script>
