<template>
  <v-card
    class="filesystem-wrapper"
    :height="height"
    :max-height="maxHeight"
    :class="{ 'no-pointer-events': dragState.overlay, 'filesystem-wrapper--tile': tile }"
    flat
    @dragover="handleDragOver"
    @dragenter.self.prevent
    @dragleave.self.prevent="handleDragLeave"
    @drop.prevent="handleDrop"
  >
    <file-system-toolbar
      v-if="tile || selected.length <= 0"
      :tile="tile"
      :roots="availableRoots"
      :root="currentRoot"
      :name="name"
      :search.sync="search"
      :path="visiblePath"
      :crumbs="crumbs"
      :disabled="disabled"
      :loading="filesLoading"
      :headers="headers"
      @root-change="handleRootChange"
      @crumb="handleCrumb"
      @refresh="refreshPath(currentPath)"
      @add-file="handleAddFileDialog"
      @add-dir="handleAddDirDialog"
      @upload="handleUpload"
      @filter="handleFilter"
      @go-to-file="handleGoToFileDialog"
    >
      <template #extra-actions>
        <slot name="extra-actions" />
      </template>
    </file-system-toolbar>

    <p
      v-if="defaultsError"
      class="px-4 py-2 mb-0 error--text"
      role="alert"
      data-tid="files-default-error"
    >
      {{ defaultsError }}
      <button
        type="button"
        class="ml-2"
        @click="refreshDefaults"
      >
        Try again
      </button>
    </p>

    <file-system-bulk-actions
      v-if="selected.length > 0"
      :tile="tile"
      :root="currentRoot"
      :path="visiblePath"
      :count="selected.length"
      @clear="selected = []"
      @remove="handleRemove(selected)"
      @create-zip="handleCreateZip(selected)"
      @enqueue="handleEnqueue(selected)"
    />

    <file-system-browser
      v-if="headers"
      v-model="selected"
      :default-tags="visibleDefaultTags"
      :headers="visibleHeaders"
      :root="currentRoot"
      :dense="dense"
      :loading="filesLoading"
      :disabled="disabled"
      :search="search"
      :files="files"
      :drag-state.sync="dragState.browserState"
      :bulk-actions="bulkActions"
      :large-thumbnails="currentRoot === 'timelapse'"
      @row-click="handleRowClick"
      @move="handleMove"
      @drag-start="handleDragStart"
    />

    <file-system-context-menu
      v-if="contextMenuState.open"
      v-model="contextMenuState.open"
      :root="currentRoot"
      :file="contextMenuState.file"
      :position-x="contextMenuState.x"
      :position-y="contextMenuState.y"
      @print="handlePrint"
      @view="handleFileOpenDialog($event, 'view')"
      @edit="handleFileOpenDialog($event, 'edit')"
      @rename="handleRenameDialog"
      @duplicate="handleDuplicateDialog"
      @remove="handleRemove"
      @download="handleDownload"
      @preheat="handlePreheat"
      @preview-gcode="handlePreviewGcode"
      @refresh-metadata="handleRefreshMetadata"
      @view-thumbnail="handleViewThumbnail"
      @enqueue="handleEnqueue"
      @create-zip="handleCreateZip"
    />

    <file-editor-dialog
      v-if="fileEditorDialogState.open"
      v-model="fileEditorDialogState.open"
      :contents="fileEditorDialogState.contents"
      :filename="fileEditorDialogState.filename"
      :loading="fileEditorDialogState.loading"
      :readonly="fileEditorDialogState.readonly"
      :line="fileEditorDialogState.line"
      :path="fileEditorDialogState.path || currentPath"
      :root="fileEditorDialogState.root || currentRoot"
      :strict-guard="tile"
      :default-status="editorDefaultTag || ''"
      :default-error="defaultsError"
      :can-reset-default="canResetDefault"
      @reset-default="resetDefault"
      @save="handleSaveFileChanges"
      @dirty="$emit('dirty', $event)"
    />

    <!-- A generic dialog to define the name of a file, or folder.
         Used to create, or rename a file or folder. -->
    <file-name-dialog
      v-if="fileNameDialogState.open"
      v-model="fileNameDialogState.open"
      :name="fileNameDialogState.value"
      :title="fileNameDialogState.title"
      :label="fileNameDialogState.label"
      @save="fileNameDialogState.handler"
    />

    <app-drag-overlay
      v-model="dragState.overlay"
      :message="$t('app.file_system.overlay.drag_files_folders_upload')"
      icon="$fileUpload"
      absolute
    />

    <!-- A save from the editor sheet is its own progress: this dialog would sit over the sheet and its X. -->
    <file-system-upload-dialog
      v-if="currentUploads.length > 0 && !(tile && view.sheetOpen)"
      :value="currentUploads.length > 0"
      :files="currentUploads"
      @cancel="handleCancelUpload"
    />

    <file-preview-dialog
      v-if="filePreviewState.open"
      v-model="filePreviewState.open"
      :file="filePreviewState.file"
      :filename="filePreviewState.filename"
      :extension="filePreviewState.extension"
      :src="filePreviewState.src"
      :type="filePreviewState.type"
      :width="filePreviewState.width"
      :readonly="filePreviewState.readonly"
      :path="currentPath"
      @remove="handleRemove"
      @download="handleDownload"
    />

    <file-system-go-to-file-dialog
      v-if="goToFileDialogOpen"
      v-model="goToFileDialogOpen"
      :root="currentRoot"
      @path-change="loadFiles"
    />
  </v-card>
</template>

<script lang="ts">
import { Component, Prop, Mixins, Watch } from 'vue-property-decorator'
import { SocketActions } from '@/api/socketActions'
import { addToSelectedQueue, queueOptions } from '@/services/print-start/queue-add'
import { PAUSED_MESSAGE, RUNNING_MESSAGE } from '@/services/print-start/guard'
import type { AppDirectory, AppFile, AppFileWithMeta, FilesUpload, FileFilterType, FileBrowserEntry, RootProperties } from '@/store/files/types'
import StateMixin from '@/mixins/state'
import FilesMixin from '@/mixins/files'
import ServicesMixin from '@/mixins/services'
import OverviewMixin from '@/mixins/overview'
import FileSystemToolbar from './FileSystemToolbar.vue'
import FileSystemBulkActions from './FileSystemBulkActions.vue'
import FileSystemBrowser from './FileSystemBrowser.vue'
import FileSystemContextMenu from './FileSystemContextMenu.vue'
import FileEditorDialog from './FileEditorDialog.vue'
import FileNameDialog from './FileNameDialog.vue'
import FileSystemUploadDialog from './FileSystemUploadDialog.vue'
import FileSystemGoToFileDialog from './FileSystemGoToFileDialog.vue'
import FilePreviewDialog from './FilePreviewDialog.vue'
import type { AppTableHeader, FileWithPath } from '@/types'
import { getFilesFromDataTransfer, hasFilesInDataTransfer } from '@/util/file-system-entry'
import { getFileDataTransferDataFromDataTransfer, hasFileDataTransferTypeInDataTransfer, setFileDataTransferDataInDataTransfer } from '@/util/file-data-transfer'
import consola from 'consola'
import { EventBus } from '@/eventBus'
import { activeSlug } from '@/services/printer-pages'
import { pathCrumbs, type Crumb } from '@/services/files/manager'
import { compareWithDefaults, defaultTags, downloadsOnly, listedFiles, opensInEditor, resetRestartNote, tapDownloads, type DefaultTag } from '@/services/files/model'
import { devModeState, refreshDevMode } from '@/services/dev-mode/state'
import { filesView } from '@/services/files/view'
import { trimThumbnails } from '@/services/jobs/thumbnail'
import { scopedPath } from '@/router/printerPagePaths'

/**
 * Represents the filesystem, bound to moonrakers supplied roots.
 * Can be configured via props to look at a specific root, or many.
 *
 * NOTE: Generally, moonraker expects the paths to include the root.
 */
@Component({
  components: {
    FileSystemToolbar,
    FileSystemBulkActions,
    FileSystemBrowser,
    FileSystemContextMenu,
    FileEditorDialog,
    FileNameDialog,
    FileSystemUploadDialog,
    FileSystemGoToFileDialog,
    FilePreviewDialog
  }
})
export default class FileSystem extends Mixins(StateMixin, FilesMixin, ServicesMixin, OverviewMixin) {
  // Can be a list of roots, or a single root.
  @Prop({ type: [String, Array], required: true })
  readonly roots!: string | string[]

  @Prop({ type: String, required: true })
  readonly name!: string

  // If dense, hide the meta and reduce the overall size.
  @Prop({ type: Boolean })
  readonly dense?: boolean

  // Constrain height
  @Prop({ type: [Number, String] })
  readonly height!: number | string

  // Constrain height
  @Prop({ type: [Number, String] })
  readonly maxHeight!: number | string

  // Allow bulk-actions
  @Prop({ type: Boolean })
  readonly bulkActions?: boolean

  // The v3 tile: its own tools (the roots are the tile header's), no card of its own.
  @Prop({ type: Boolean })
  readonly tile?: boolean

  // The root to show, when the tile header picks it.
  @Prop({ type: String })
  readonly activeRoot?: string

  // Maintains the path and root.
  currentRoot = ''

  // Maintains search state.
  search = ''

  // Maintains filter state.
  get filters (): FileFilterType[] {
    return this.$store.state.config.uiSettings.fileSystem.activeFilters[this.currentRoot] ?? []
  }

  set filters (value: FileFilterType[]) {
    this.$store.dispatch('config/updateFileSystemActiveFilters', { root: this.currentRoot, value })
  }

  // Maintains content menu state.
  contextMenuState: any = {
    open: false,
    x: 0,
    y: 0,
    file: null
  }

  // Maintains drag overlay state.
  dragState = {
    browserState: false, // indicates if our browser is in a drag state.
    overlay: false // toggles our overlay for file drops.
  }

  // Maintains any selected items and their state.
  selected: FileBrowserEntry[] = []

  defaults: Record<string, DefaultTag> = Object.create(null)
  defaultsError = ''
  resettingDefault = false
  defaultsRequest = 0
  defaultsGone = false

  get comparesDefaults (): boolean {
    return !this.defaultsGone && !!this.tile && this.currentRoot === 'config' && devModeState.enabled === true &&
      this.$store.getters['server/isMuonPrinter'] === true && this.socketConnected && !this.rootProperties.readonly
  }

  get defaultsKey (): string {
    return this.comparesDefaults
      ? JSON.stringify([this.panelTarget, this.currentPath, this.files.map(f => [f.name, f.size, f.modified])])
      : ''
  }

  @Watch('defaultsKey', { immediate: true })
  async refreshDefaults () {
    const request = ++this.defaultsRequest
    const key = this.defaultsKey
    this.defaults = Object.create(null)
    this.defaultsError = ''
    if (!key) return
    const current = () => request === this.defaultsRequest && key === this.defaultsKey
    try {
      const [mine, originals] = await Promise.all(['config', 'defaults'].map(root => SocketActions.serverFilesListRoot(root)))
      if (!current()) return
      const states = compareWithDefaults(listedFiles(mine), listedFiles(originals))
      for (const [path, state] of Object.entries(states)) {
        if (!current()) return
        if (state !== 'check') continue
        const slash = path.lastIndexOf('/')
        const dir = slash < 0 ? '' : `/${path.slice(0, slash)}`
        const filename = path.slice(slash + 1)
        const copies = await Promise.all(['config', 'defaults'].map(root =>
          this.getFile<string>(filename, `${root}${dir}`, 0, { responseType: 'text', transformResponse: [v => v] })))
        states[path] = copies[0].data === copies[1].data ? 'same' : 'changed'
      }
      if (current()) this.defaults = defaultTags(states)
    } catch {
      if (current()) this.defaultsError = 'Cannot compare your configuration with the defaults. Try again.'
    }
  }

  get visibleDefaultTags (): Record<string, DefaultTag> {
    if (!this.comparesDefaults) return {}
    const prefix = this.visiblePath ? `${this.visiblePath}/` : ''
    return Object.fromEntries(Object.entries(this.defaults)
      .filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
      .map(([path, tag]) => [path.slice(prefix.length), tag]))
  }

  get editorDefaultTag (): DefaultTag | undefined {
    const editor = this.fileEditorDialogState
    if (!this.comparesDefaults || !editor.open || editor.target !== this.panelTarget || editor.root !== 'config') return
    const path = `${editor.path}/${editor.filename}`.slice('config/'.length)
    return this.defaults[path]
  }

  get canResetDefault (): boolean {
    return this.editorDefaultTag === 'changed' && !this.fileEditorDialogState.readonly
  }

  async resetDefault (accept?: (contents: string) => void) {
    if (!this.canResetDefault || this.resettingDefault) return
    const editor = this.fileEditorDialogState
    const target = this.panelTarget
    const current = () => this.comparesDefaults && this.panelTarget === target &&
      this.fileEditorDialogState === editor && editor.open && !editor.readonly && editor.root === 'config'
    const dir = editor.path.slice('config'.length).replace(/^\//, '')
    this.resettingDefault = true
    editor.loading = true
    try {
      const ok = await this.$confirm(`Replace ${editor.filename} with its Muon3D default? Unsaved changes to this file will be lost.`, {
        title: 'Reset to default?', buttonTrueText: 'Reset to default', buttonFalseText: 'Cancel'
      })
      if (!ok || !current()) return
      if (await refreshDevMode() !== true) {
        if (this.panelTarget === target && this.fileEditorDialogState === editor) this.defaultsError = 'The printer did not confirm Developer mode. The file was not changed.'
        return
      }
      if (!current()) return
      const original = await this.getFile<string>(editor.filename, dir ? `defaults/${dir}` : 'defaults', 0, { responseType: 'text', transformResponse: [v => v] })
      if (!current()) return
      const saved = await this.uploadFiles([new File([original.data], editor.filename)], dir, 'config', false, current)
      if (!saved || saved.length !== 1) throw new Error('The file was not saved')
      if (!current()) return
      editor.contents = original.data
      accept?.(original.data)
      this.defaultsError = ''
      if (this.busy) {
        EventBus.$emit(resetRestartNote(this.printerName, true), { type: 'warning', timeout: 8000 })
      } else {
        const restart = await this.$confirm(resetRestartNote(this.printerName, false), {
          title: 'Restart Klipper now?', buttonTrueText: 'Restart Klipper', buttonFalseText: 'Not now'
        })
        if (restart && current() && !this.busy) {
          SocketActions.printerFirmwareRestart()
          await this._klipperReset()
        }
      }
      if (current()) await this.refreshDefaults()
    } catch {
      if (current()) this.defaultsError = 'Could not complete the reset. Check the file before trying again.'
    } finally {
      this.resettingDefault = false
      editor.loading = false
    }
  }

  // Maintains the file editor dialog state.
  fileEditorDialogState: any = {
    open: false,
    contents: '',
    filename: '',
    loading: false,
    readonly: false,
    line: 0,
    path: '',
    root: ''
  }

  // Maintains the name change dialog state.
  fileNameDialogState: any = {
    open: false,
    title: '',
    value: '',
    label: '',
    handler: ''
  }

  filePreviewState: any = {
    open: false,
    filename: '',
    src: '',
    type: ''
  }

  goToFileDialogOpen = false

  /** Ends the wait for a preview's picture. */
  stopPreviewWait: (() => void) | null = null

  // The list stays open from folder to folder: the pictures of those left behind are cut back.
  @Watch('currentPath')
  onFolderChange () {
    trimThumbnails()
  }

  @Watch('filePreviewState.open')
  onFilePreviewStateChanged (value: boolean) {
    // Only what this preview made: a print's picture belongs to the thumbnail cache, which still shows it (KAN-721).
    if (!value && this.filePreviewState.ownsSrc) {
      URL.revokeObjectURL(this.filePreviewState.src)
    }
    // A picture that never came is waited for no longer.
    if (!value) this.stopPreviewWait?.()
  }

  // Gets available roots.
  get availableRoots (): string[] {
    const roots = !Array.isArray(this.roots)
      ? [this.roots]
      : this.roots

    if (
      roots.length > 0 &&
      !roots.includes(this.currentRoot)
    ) {
      this.currentRoot = roots[0]
    }

    return roots
  }

  // Properties of the current root.
  get rootProperties (): RootProperties {
    return this.$store.getters['files/getRootProperties'](this.currentRoot) as RootProperties
  }

  // If this root is available or not.
  get disabled () {
    return !this.$store.getters['files/isRootAvailable'](this.currentRoot)
  }

  @Watch('disabled')
  onDisabledChange (val: boolean) {
    // We know this always fires on mount, so we rely on it for our initial
    // load too.
    if (!val) {
      this.loadFiles(this.currentPath)
    }
  }

  // The available headers, based on the current root and system configuration.
  get headers (): AppTableHeader[] {
    // Base headers. All roots have these.
    let headers: any = [
      { text: '', value: 'data-table-icons', sortable: false, width: '24px' },
      {
        text: this.$t('app.general.table.header.name'),
        value: 'name'
      }
    ]

    // If this is a gcode root, then metadata is available, including potentially history data.
    // Print time, filament and layer height lead; the rest are a click away in the column picker.
    if (this.currentRoot === 'gcodes') {
      const more = false
      headers = [
        ...headers,
        { text: this.$t('app.general.table.header.estimated_time'), value: 'estimated_time', configurable: true },
        { text: this.$t('app.general.table.header.filament'), value: 'filament_total', configurable: true },
        { text: this.$t('app.general.table.header.filament_weight_total'), value: 'filament_weight_total', configurable: true },
        { text: this.$t('app.general.table.header.layer_height'), value: 'layer_height', configurable: true },
        { text: this.$t('app.general.table.header.height'), value: 'object_height', configurable: true, visible: more },
        { text: this.$t('app.general.table.header.first_layer_height'), value: 'first_layer_height', configurable: true, visible: more },
        { text: this.$t('app.general.table.header.filament_name'), value: 'filament_name', configurable: true, visible: more },
        { text: this.$t('app.general.table.header.filament_type'), value: 'filament_type', configurable: true, visible: more },
        { text: this.$t('app.general.table.header.filament_used'), value: 'history.filament_used', configurable: true, visible: more },
        { text: this.$t('app.general.table.header.nozzle_diameter'), value: 'nozzle_diameter', configurable: true, visible: more },
        { text: this.$t('app.general.table.header.slicer'), value: 'slicer', configurable: true, visible: more },
        { text: this.$t('app.general.table.header.slicer_version'), value: 'slicer_version', configurable: true, visible: more },
        { text: this.$t('app.general.table.header.print_duration'), value: 'history.print_duration', configurable: true, visible: more },
        { text: this.$t('app.general.table.header.total_duration'), value: 'history.total_duration', configurable: true, visible: more },
        { text: this.$t('app.general.table.header.first_layer_bed_temp'), value: 'first_layer_bed_temp', configurable: true, visible: more },
        { text: this.$t('app.general.table.header.first_layer_extr_temp'), value: 'first_layer_extr_temp', configurable: true, visible: more },
        { text: this.$t('app.general.table.header.chamber_temp'), value: 'chamber_temp', configurable: true, visible: more },
        {
          text: this.$t('app.general.table.header.last_printed'),
          value: 'print_start_time',
          configurable: true,
          visible: more
        }
      ]
    }

    // Final headers. All roots have these.
    headers = [
      ...headers,
      { text: this.$t('app.general.table.header.modified'), value: 'modified', width: '1%', configurable: true },
      { text: this.$t('app.general.table.header.size'), value: 'size', width: '1%', configurable: true },
      // Each row's own menu (the same one a right-click opens).
      { text: '', value: 'data-table-actions', sortable: false, width: '40px' }
    ]

    // Return headers
    const key = `${this.currentRoot}_${this.name}`
    return this.$store.getters['config/getMergedTableHeaders'](headers, key)
  }

  get visibleHeaders (): AppTableHeader[] {
    return this.headers.filter(header => header.visible || header.visible === undefined)
  }

  // The current path for the given root.
  get currentPath () {
    return this.$store.getters['files/getCurrentPathByRoot'](this.currentRoot) || this.currentRoot
  }

  set currentPath (path: string) {
    this.$store.dispatch('files/updateCurrentPathByRoot', { root: this.currentRoot, path })
  }

  // Returns the current path with no root.
  get visiblePath (): string {
    if (
      this.currentPath &&
      this.currentPath.startsWith(`${this.currentRoot}`)
    ) {
      const dirs = this.currentPath.split('/')
      dirs.shift()
      return (dirs)
        ? dirs.join('/')
        : ''
    }
    return this.currentPath
  }

  // The folders from the root down to here, each one a way back up.
  get crumbs (): Crumb[] {
    return pathCrumbs(this.currentRoot, this.visiblePath)
  }

  handleCrumb (crumb: Crumb) {
    this.selected = []
    this.loadFiles(crumb.path ? `${this.currentRoot}/${crumb.path}` : this.currentRoot)
  }

  // Get the available files given the current root and path.
  get files (): FileBrowserEntry[] {
    const files = this.getAllFiles()

    const showHidden = !!this.$store.state.config.uiSettings.fileSystem.showHiddenFiles
    const filteredFiles = files.filter(file => {
      if (!showHidden && file.name.match(/^\.(?!\.$)/)) {
        return false
      }

      if (this.currentRoot === 'timelapse' && file.type === 'file' && file.extension === 'jpg') {
        return false
      }

      for (const filter of this.filters) {
        switch (filter) {
          case 'hidden_files':
            if (file.name.match(/^\.(?!\.$)/)) {
              return false
            }
            break

          case 'moonraker_backup_files':
            if (file.type === 'file' && file.filename === '.moonraker.conf.bkp') {
              return false
            }
            break

          case 'klipper_backup_files':
            if (file.type === 'file' && file.filename.match(/^printer-\d{8}_\d{6}\.cfg$/)) {
              return false
            }
            break

          case 'print_start_time':
            if (file.type === 'file' && file.print_start_time !== null) {
              return false
            }
            break

          case 'rolled_log_files':
            if (file.type === 'file' && (
              file.filename.match(/\.\d{4}-\d{2}-\d{2}(_\d{2}-\d{2}-\d{2})?$/) ||
              file.filename.match(/\.log\.\d+$/)
            )) {
              return false
            }
            break

          case 'crowsnest_backup_files':
            if (file.type === 'file' && file.filename.match(/^crowsnest\.conf\.\d{4}-\d{2}-\d{2}-\d{4}$/)) {
              return false
            }
            break
        }
      }

      return true
    })

    return filteredFiles
  }

  getAllFiles () {
    const items = this.$store.getters['files/getDirectory'](this.currentPath) as FileBrowserEntry[] | undefined

    return items ?? []
  }

  @Watch('files')
  onFilesChange () {
    // Metadata and thumbnails refresh the list often; only drop what is gone.
    if (!this.selected.length) return
    const names = new Set(this.files.map(f => f.name))
    const kept = this.selected.filter(item => names.has(item.name))
    if (kept.length !== this.selected.length) this.selected = kept
  }

  // Determine if we're waiting for a directory load on our current path.
  get filesLoading () {
    return this.hasWaitsBy(`${this.$waits.onFileSystem}/${this.currentRoot}/`)
  }

  // Get a list of currently active uploads.
  get currentUploads (): FilesUpload[] {
    return this.$store.state.files.uploads
  }

  get fileDropRoot () {
    return this.$route.meta?.fileDropRoot
  }

  includeTimelapseThumbnailFiles (items: FileBrowserEntry[]) {
    const thumbnailFilenames = new Set(items
      .filter((item): item is AppFileWithMeta => item.type === 'file' && item.extension !== 'jpg' && 'thumbnails' in item)
      .flatMap(item => item.thumbnails
        ? item.thumbnails.map(thumbnail => thumbnail.relative_path)
        : []
      ))

    const thumbnails = this.getAllFiles()
      .filter(file => file.type === 'file' && thumbnailFilenames.has(file.filename))

    items.push(...thumbnails)
  }

  // Files' editor sheet is open in this tile or the other: no upload dialog over it.
  view = filesView

  @Watch('fileEditorDialogState.open')
  onSheet (open: boolean) {
    if (this.tile) this.view.sheetOpen = open
  }

  beforeDestroy () {
    this.defaultsGone = true
    if (this.tile && this.fileEditorDialogState.open) this.view.sheetOpen = false
  }

  @Watch('activeRoot')
  onActiveRoot (root?: string) {
    if (!root || !this.availableRoots.includes(root)) return
    if (root !== this.currentRoot) this.handleRootChange(root)
    else this.loadFiles(this.currentPath)
  }

  /**
   * Opens a file by where it is (`dir` below the root), at a line: the macros'
   * Edit and `?open=` come here. The folder it is in is shown behind the editor.
   */
  async openPath (root: string, dir: string, name: string, line = 0) {
    const path = dir ? `${root}/${dir}` : root
    if (!this.availableRoots.includes(root)) {
      // A folder this tile doesn't list (config with Developer mode off): the file is read, never changed.
      await this.handleFileOpenDialog(this.fileAt(path, name, true), 'edit', line, { path, root, readonly: true })
      return
    }
    if (this.currentRoot !== root) this.handleRootChange(root)
    this.loadFiles(path)
    await this.$nextTick()
    await this.handleFileOpenDialog(this.fileAt(path, name, this.rootProperties.readonly), 'edit', line)
  }

  /** A file by where it is, for opening before the folder's listing has it. */
  fileAt (path: string, name: string, readonly: boolean): AppFile {
    const dot = name.lastIndexOf('.')
    return {
      type: 'file',
      name,
      filename: name,
      extension: dot >= 0 ? name.slice(dot + 1).toLowerCase() : '',
      path,
      size: 0,
      modified: 0,
      permissions: readonly ? 'r' : 'rw'
    } as AppFile
  }

  // If the root changes, reset the path and load the root path files.
  handleRootChange (root: string) {
    if (root.length) {
      this.currentRoot = root
      this.loadFiles(root)
    }
  }

  // Sets a new path and loads the files if necessary.
  loadFiles (path: string) {
    if (!this.disabled) {
      this.currentPath = path
      if (this.files.length <= 0) {
        this.refreshPath(path)
      }
    }
  }

  // Refreshes a path by loading the directory.
  refreshPath (path: string) {
    if (path && !this.disabled) SocketActions.serverFilesGetDirectory(this.currentRoot, path)
  }

  // Handles a user filtering the data.
  handleFilter (filters: any) {
    this.filters = filters
  }

  // Handles a user clicking a file row.
  handleRowClick (item: FileBrowserEntry, event: MouseEvent) {
    if (this.disabled) {
      return
    }

    if (this.contextMenuState.open) {
      this.contextMenuState.open = false

      if (event.type !== 'contextmenu') {
        return
      }
    }

    if (item.type === 'directory') {
      if (event.type === 'click') {
        if (item.dirname === '..') {
          const dirs = this.currentPath.split('/')
          const newpath = dirs.slice(0, -1).join('/')

          this.loadFiles(newpath)
        } else {
          this.loadFiles(`${this.currentPath}/${item.dirname}`)
        }

        // Clear selected bulk items if we're navigating folders.
        this.selected = []

        return
      } else if (item.dirname === '..' || item.permissions === 'r' || this.rootProperties.readonly) {
        return
      }
    }

    if (
      this.selected.length !== 0 &&
      !this.selected.some(x => x.name === item.name)
    ) {
      return
    }

    if (
      item.type === 'file' &&
      event.type === 'click'
    ) {
      if (
        this.tile &&
        !this.rootProperties.canView.includes(`.${item.extension}`) &&
        tapDownloads(this.currentRoot, item.name, item.size)
      ) {
        // Logs, files over 2 MB and anything that isn't text download: they aren't loaded into the editor.
        this.handleDownload(item)

        return
      }

      if (this.$store.state.config.uiSettings.editor.autoEditExtensions.includes(`.${item.extension}`)) {
        this.handleFileOpenDialog(item, 'edit')

        return
      } else if (this.rootProperties.canView.includes(`.${item.extension}`)) {
        this.handleFileOpenDialog(item, 'view')

        return
      }
    }

    // Open the context menu
    this.contextMenuState.x = event.clientX
    this.contextMenuState.y = event.clientY
    this.contextMenuState.file = this.selected.length > 1
      ? this.selected
      : item
    this.$nextTick(() => {
      this.contextMenuState.open = true
    })
  }

  /**
   * ===========================================================================
   * Dialog handling.
   * ===========================================================================
  */
  handleRenameDialog (item: FileBrowserEntry) {
    if (this.disabled) return

    const [title, label] = item.type === 'file'
      ? [this.$t('app.file_system.title.rename_file'), this.$t('app.file_system.label.file_name')]
      : [this.$t('app.file_system.title.rename_dir'), this.$t('app.file_system.label.dir_name')]

    this.fileNameDialogState = {
      open: true,
      title,
      label,
      value: item.name,
      handler: this.handleRename
    }
  }

  handleDuplicateDialog (item: FileBrowserEntry) {
    if (this.disabled) return

    const [title, label] = item.type === 'file'
      ? [this.$t('app.file_system.title.duplicate_file'), this.$t('app.file_system.label.file_name')]
      : [this.$t('app.file_system.title.duplicate_dir'), this.$t('app.file_system.label.dir_name')]

    this.fileNameDialogState = {
      open: true,
      title,
      label,
      value: item.name,
      handler: this.handleDuplicate
    }
  }

  handleAddFileDialog () {
    if (this.disabled) return
    this.fileNameDialogState = {
      open: true,
      title: this.$t('app.file_system.title.add_file'),
      label: this.$t('app.file_system.label.file_name'),
      value: '',
      handler: this.handleAddFile
    }
  }

  handleAddDirDialog () {
    if (this.disabled) return
    this.fileNameDialogState = {
      open: true,
      title: this.$t('app.file_system.title.add_dir'),
      label: this.$t('app.file_system.label.dir_name'),
      value: '',
      handler: this.handleAddDir
    }
  }

  handleGoToFileDialog () {
    if (this.disabled) return
    this.goToFileDialogOpen = true
  }

  async handleFileOpenDialog (file: AppFile, mode: 'edit' | 'view' | undefined = undefined, line = 0, at?: { path: string, root: string, readonly: boolean }) {
    const target = this.panelTarget
    const path = at?.path ?? this.currentPath
    const root = at?.root ?? this.currentRoot
    try {
      const viewOnly = mode
        ? mode === 'view'
        : this.rootProperties.canView.includes(`.${file.extension}`)

      // Grab the file. This should provide a dialog.
      const response = await this.getFile(
        file.filename,
        at?.path ?? this.currentPath,
        file.size,
        {
          responseType: viewOnly ? 'arraybuffer' : 'text',
          transformResponse: [v => v]
        }
      )

      if (viewOnly) {
        // Open the file preview dialog.
        const type = response.headers['content-type']
        const blob = new Blob([response.data], { type })
        this.filePreviewState = {
          open: true,
          file,
          filename: file.filename,
          extension: file.extension,
          src: URL.createObjectURL(blob),
          ownsSrc: true,
          type,
          readonly: file.permissions === 'r' || this.rootProperties.readonly
        }
      } else {
        // Open the edit dialog.
        this.fileEditorDialogState = {
          open: true,
          contents: response.data,
          filename: file.filename,
          loading: false,
          readonly: !!at?.readonly || file.permissions === 'r' || this.rootProperties.readonly,
          line,
          path,
          root,
          target
        }
      }
    } catch (error: unknown) {
      consola.error('[FileSystem] open file', error)
    }
  }

  async handlePreviewGcode (file: AppFile | AppFileWithMeta) {
    try {
      const response = await this.getGcode(file)

      const gcode = response?.data

      if (!gcode) return

      this.$router.push({ path: scopedPath('/preview', activeSlug()) })

      this.$store.dispatch('gcodePreview/loadGcode', {
        file,
        gcode
      })
    } catch (error: unknown) {
      consola.error('[FileSystem] preview gcode', error)
    }
  }

  handleRefreshMetadata (file: AppFileWithMeta) {
    const filename = file.path ? `${file.path}/${file.filename}` : file.filename

    SocketActions.serverFilesMetadata(filename)
  }

  async handleViewThumbnail (file: AppFileWithMeta) {
    const thumb = this.getThumb(file, this.currentRoot, file.path, true, file.modified)

    if (thumb) {
      this.filePreviewState = {
        open: true,
        filename: file.filename,
        src: thumb.url,
        type: 'image/any',
        width: thumb.width
      }
      // Over a transport the picture may still be on its way: it goes into the preview when it arrives.
      if (!thumb.url) {
        this.stopPreviewWait?.()
        const stop = this.stopPreviewWait = this.$watch(() => this.getThumb(file, this.currentRoot, file.path, true, file.modified)?.url, (url?: string) => {
          if (!url) return
          stop()
          if (this.filePreviewState.open && this.filePreviewState.filename === file.filename) this.filePreviewState.src = url
        })
      }
    }
  }

  /**
   * ===========================================================================
   * Core file handling.
   * ===========================================================================
  */
  /**
   * Print goes the way Jobs and Overview print: asked first, with the plate
   * check, Control's readiness, and Spoolman's dialog before it starts.
   */
  async handlePrint (file: AppFile) {
    if (this.disabled) return

    const filename = file.path ? `${file.path}/${file.filename}` : file.filename

    if (!this.controlReady || this.busy) {
      EventBus.$emit(
        this.busy && this.controlReady
          ? (this.printerPaused ? PAUSED_MESSAGE : this.printerPrinting ? RUNNING_MESSAGE : 'The printer is busy. Wait for it to finish first.')
          : `Can't print yet: ${this.notReadyReason}.`,
        { type: 'warning', timeout: 5000 }
      )
      return
    }

    await this.printAgain(filename)
  }

  async handleSaveFileChanges (contents: string, restart: string) {
    // An emptied file is saved too (the tile); the older cards still skip it.
    if (contents.length > 0 || (this.tile && typeof contents === 'string')) {
      const file = new File([contents], this.fileEditorDialogState.filename)
      if (!restart && this.fileEditorDialogState.open) this.fileEditorDialogState.loading = true

      await this.uploadFile(file, this.visiblePath, this.currentRoot, false)
      this.fileEditorDialogState.loading = false
      if (restart) {
        if (restart === 'moonraker') {
          this.serviceRestartMoonraker()
          return
        }
        if (restart === 'klipper') {
          this.firmwareRestartKlippy()
          return
        }
        this.serviceRestartByName(restart)
      }
    }
  }

  handleMove (source: FileBrowserEntry | FileBrowserEntry[], destination: AppDirectory) {
    let destinationPath = `${this.currentPath}/${destination.dirname}`
    if (destination.dirname === '..') {
      const arr = this.currentPath.split('/')
      arr.pop()
      destinationPath = arr.join('/')
    }

    const items = Array.isArray(source)
      ? source.filter(item => item.name !== '..')
      : [source]

    if (this.currentRoot === 'timelapse') {
      this.includeTimelapseThumbnailFiles(items)
    }

    items.forEach((item) => {
      const src = `${this.currentPath}/${item.name}`
      const dest = destinationPath
        ? `${destinationPath}/${item.name}`
        : `${item.name}`
      SocketActions.serverFilesMove(src, dest)
    })
  }

  handleDragStart (item: FileBrowserEntry, items: FileBrowserEntry[], dataTransfer: DataTransfer) {
    if (item.type === 'file') {
      const url = this.createFileUrl(item.name, this.currentPath)

      dataTransfer.setData('text/html', `<A HREF="${encodeURI(url)}">${item.filename}</A>`)
      dataTransfer.setData('text/plain', url)
      dataTransfer.setData('text/uri-list', url)
    }

    setFileDataTransferDataInDataTransfer(dataTransfer, 'files', {
      path: this.currentPath,
      items: items.map(file => file.name)
    })

    if (this.currentRoot === 'gcodes') {
      const files = items
        .filter((item): item is AppFile => item.type === 'file' && this.rootProperties.accepts.includes(`.${item.extension}`))

      if (files.length > 0) {
        setFileDataTransferDataInDataTransfer(dataTransfer, 'jobs', {
          path: files[0].path,
          items: files.map(file => file.name)
        })
      }
    }
  }

  handleRename (name: string) {
    const src = `${this.currentPath}/${this.fileNameDialogState.value}`
    const dest = `${this.currentPath}/${name}`
    SocketActions.serverFilesMove(src, dest)
  }

  handleDuplicate (name: string) {
    const src = `${this.currentPath}/${this.fileNameDialogState.value}`
    const dest = `${this.currentPath}/${name}`
    SocketActions.serverFilesCopy(src, dest)
  }

  async handleRemove (file: FileBrowserEntry | FileBrowserEntry[]) {
    if (this.disabled) return

    const items = Array.isArray(file)
      ? file.filter(item => item.name !== '..')
      : [file]

    // Work out what to delete now: the folder can change while the dialog is open.
    const base = this.currentPath
    const targets = items.map(item => ({
      type: item.type,
      path: item.type === 'directory' ? `${base}/${item.dirname}` : `${base}/${(item as AppFile).filename}`
    }))

    const result = await this.$confirm(
      this.$tc('app.general.simple_form.msg.confirm_delete', items.length),
      { title: this.$tc('app.general.label.confirm'), color: 'card-heading', icon: '$error' }
    )

    if (result) {
      this.filePreviewState.open = false

      if (this.currentRoot === 'timelapse') {
        this.includeTimelapseThumbnailFiles(items)
      }

      targets.forEach((target) => {
        if (target.type === 'directory') SocketActions.serverFilesDeleteDirectory(target.path, true)
        if (target.type === 'file') SocketActions.serverFilesDeleteFile(target.path)
      })
    }
  }

  async handleUpload (files: FileList | File[] | FileWithPath[], print: boolean) {
    const wait = `${this.$waits.onFileSystem}/${this.currentPath}/`

    this.$store.dispatch('wait/addWait', wait)

    const target = this.panelTarget
    const stillCurrent = () => target === this.panelTarget
    const path = this.visiblePath
    const root = this.currentRoot
    const list = Array.from(files as ArrayLike<File | FileWithPath>)

    // Printing starts after the upload, through the same asked-first path as every other print.
    let uploaded: string[] | false = false
    try {
      uploaded = await this.uploadFiles(files, path, root, false, stillCurrent)
    } finally {
      this.$store.dispatch('wait/removeWait', wait)
    }

    if (uploaded === false || !stillCurrent()) {
      EventBus.$emit('Stopped: the printer changed', { type: 'warning', timeout: 5000 })
      return
    }

    if (print && root === 'gcodes' && list.length === 1) {
      const [fullPath, fileObject] = this.getFullPathAndFile(path, list[0])
      const filepath = fullPath ? `${fullPath}/${fileObject.name}` : fileObject.name
      // Only a file that really uploaded: never an older copy left on the printer.
      if (uploaded.includes(filepath)) await this.printAgain(filepath)
    }
  }

  handleCancelUpload (file: FilesUpload) {
    if (!file.complete) {
      // Hasn't started uploading...
      if (file.loaded === 0) {
        this.$store.dispatch('files/updateFileUpload', {
          filepath: file.filepath,
          cancelled: true
        })
      }

      // Started uploading, but not complete.
      if (file.loaded > 0 && file.loaded < file.size) {
        file.abortController.abort()
      }
    }
  }

  handleAddDir (name: string) {
    SocketActions.serverFilesPostDirectory(`${this.currentPath}/${name}`)
  }

  async handleAddFile (name: string) {
    const file = new File([], name)
    const root = this.currentRoot
    const path = this.currentPath
    await this.uploadFile(file, this.visiblePath, root, false)
    // A file just made is opened to write in (a log or a picture isn't: it has nothing to write).
    if (this.tile && !downloadsOnly(root) && opensInEditor(name, 0) && !this.rootProperties.readonly) {
      await this.handleFileOpenDialog(this.fileAt(path, name, false), 'edit')
    }
  }

  handleDownload (file: AppFile) {
    this.downloadFile(file.filename, this.currentPath)
  }

  handlePreheat (file: AppFileWithMeta) {
    if (this.disabled) return
    if (
      file.first_layer_extr_temp &&
      file.first_layer_bed_temp &&
      !this.printerPrinting &&
      !this.printerPaused &&
      this.klippyReady
    ) {
      if (file.first_layer_extr_temp > 0) {
        this.sendGcode(`M104 S${file.first_layer_extr_temp}`)
      }
      if (file.first_layer_bed_temp > 0) {
        this.sendGcode(`M140 S${file.first_layer_bed_temp}`)
      }
      if (file.chamber_temp && file.chamber_temp > 0) {
        this.sendGcode(`M141 S${file.chamber_temp}`)
      }
    }
  }

  handleEnqueue (file: FileBrowserEntry | FileBrowserEntry[]) {
    if (this.disabled) return

    const items = Array.isArray(file) ? file : [file]
    const filenames = items
      .filter((item): item is AppFile => item.type === 'file' && this.rootProperties.accepts.includes(`.${item.extension}`))
      .map(file => file.path ? `${file.path}/${file.filename}` : file.filename)

    if (filenames.length > 0) {
      addToSelectedQueue(filenames, queueOptions(this))
    }
  }

  handleCreateZip (file: FileBrowserEntry | FileBrowserEntry[]) {
    const date = new Date()
    const year = date.getFullYear().toString()
    const month = (date.getMonth() + 1).toString().padStart(2, '0')
    const day = date.getDate().toString().padStart(2, '0')
    const hours = date.getHours().toString().padStart(2, '0')
    const minutes = date.getMinutes().toString().padStart(2, '0')
    const seconds = date.getSeconds().toString().padStart(2, '0')
    const timestamp = `${year}${month}${day}-${hours}${minutes}${seconds}`

    const dest = Array.isArray(file)
      ? `${this.currentPath}/${timestamp}.zip`
      : `${this.currentPath}/${file.name}-${timestamp}.zip`

    const items = (Array.isArray(file) ? file : [file])
      .map(item => `${this.currentPath}/${item.name}`)

    SocketActions.serverFilesZip(dest, items)
  }

  /**
   * ===========================================================================
   * Drag handling.
   * ===========================================================================
  */
  handleDragOver (event: DragEvent) {
    if (
      !this.fileDropRoot &&
      !this.rootProperties.readonly &&
      !this.dragState.browserState &&
      event.dataTransfer &&
      (
        hasFilesInDataTransfer(event.dataTransfer) ||
        hasFileDataTransferTypeInDataTransfer(event.dataTransfer, 'files')
      )
    ) {
      event.preventDefault()

      this.dragState.overlay = true

      event.dataTransfer.dropEffect = 'copy'
    }
  }

  handleDragLeave () {
    this.dragState.overlay = false
  }

  async handleDrop (event: DragEvent) {
    this.dragState.overlay = false

    if (
      !this.fileDropRoot &&
      !this.rootProperties.readonly &&
      event.dataTransfer
    ) {
      event.stopPropagation()
      if (hasFileDataTransferTypeInDataTransfer(event.dataTransfer, 'files')) {
        if (event.target !== event.currentTarget) return
        const files = getFileDataTransferDataFromDataTransfer(event.dataTransfer, 'files')

        for (const file of files.items) {
          const src = `${files.path}/${file}`
          const dest = `${this.currentPath}/${file}`
          SocketActions.serverFilesCopy(src, dest)
        }
      } else if (hasFilesInDataTransfer(event.dataTransfer)) {
        const files = await getFilesFromDataTransfer(event.dataTransfer)

        if (files) {
          this.handleUpload(files, false)
        }
      }
    }
  }
}
</script>

<style lang="scss" scoped>
  .filesystem-wrapper--tile {
    background: transparent !important;
  }

  .filesystem-wrapper,
  .file-system,
  .file-system :deep(.v-data-table) {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    height: 100%;
  }

  .v-text-field .v-select__slot .v-select__selection--comma {
    min-width: min-content;
  }

  .dragOverlay.v-overlay--active {
    border: dashed 3px #616161;
  }

  :deep(.dragOverlay > .v-overlay__content) {
    width: 100%;
  }
</style>
