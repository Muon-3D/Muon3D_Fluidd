<template>
  <v-dialog
    :value="open"
    max-width="420"
    content-class="job-ready__dialog"
    @input="!$event && close()"
  >
    <div
      class="job-ready"
      data-tid="job-ready"
    >
      <!-- A G-code file: ready to print. -->
      <template v-if="mode === 'gcode'">
        <div class="job-ready__head">
          <h2>Ready to print</h2>
          <button
            type="button"
            aria-label="Close"
            @click="close"
          >
            <frame-icon name="x" />
          </button>
        </div>
        <div class="job-ready__picture">
          <img
            v-if="job && job.thumbnail"
            :src="job.thumbnail"
            alt=""
          >
          <v-progress-circular
            v-else-if="!job && !(listFailed && !listLoaded) && !listedMissing"
            indeterminate
            size="28"
            width="3"
          />
          <frame-icon
            v-else
            name="jobs"
            large
          />
        </div>
        <b class="job-ready__title">{{ job ? job.title : titleOf(filename) }}</b>
        <template v-if="!job && listFailed && !listLoaded">
          <span
            class="job-ready__facts"
            role="alert"
            data-tid="job-ready-error"
          >Couldn't load the file list</span>
          <button
            type="button"
            class="cbtn"
            data-tid="job-ready-retry"
            @click="loadFiles"
          >
            Try again
          </button>
        </template>
        <span
          v-else-if="!job && listedMissing"
          class="job-ready__facts"
          data-tid="job-ready-empty"
        >{{ listEmpty ? 'No G-code on the printer yet' : 'This file is not on the printer' }}</span>
        <span
          v-else
          class="job-ready__facts"
        >{{ job ? job.facts : 'Reading what the slicer wrote…' }}</span>
        <ul
          v-if="checks.length"
          class="job-ready__checks"
        >
          <li
            v-for="check in checks"
            :key="check.text"
            :class="{ 'job-ready__check--warn': !check.ok }"
          >
            <v-icon x-small>
              {{ check.ok ? '$check' : '$warning' }}
            </v-icon>
            {{ check.text }}
          </li>
        </ul>
        <button
          type="button"
          class="cbtn cbtn--primary cbtn--wide job-ready__go"
          :disabled="!job || !klippyReady || (busy && !canQueue)"
          data-tid="job-ready-print"
          @click="go"
        >
          {{ busy ? (canQueue ? `Add to queue · starts after ${printingTitle || 'this print'}` : 'The printer is busy') : 'Print now' }}
        </button>
        <button
          type="button"
          class="cbtn cbtn--wide"
          data-tid="job-ready-keep"
          @click="close"
        >
          Just keep it
        </button>
      </template>

      <!-- A model: it has to be sliced first. -->
      <template v-else>
        <div class="job-ready__head">
          <h2>
            <frame-icon name="slice" />
            {{ models.length === 1 ? models[0] : `${models.length} models` }}
          </h2>
          <button
            type="button"
            aria-label="Close"
            @click="close"
          >
            <frame-icon name="x" />
          </button>
        </div>
        <filament-choice
          v-if="sliceable.length"
          :value="filament"
          :choices="filamentChoices"
          :loaded="loadedName"
          @input="chosen = $event"
        />
        <p
          v-if="sliceable.length && filament && loadedName && filament !== loadedName"
          class="job-ready__about"
          data-tid="job-ready-not-loaded"
        >
          {{ loadedName }} is loaded now. Load {{ filament }} before you print.
        </p>
        <p
          v-if="unsliceable.length"
          class="job-ready__about"
          data-tid="job-ready-unsliceable"
        >
          Slice can't open {{ unsliceable.join(', ') }}: it takes STL, OBJ and 3MF. Export {{ unsliceable.length === 1 ? 'it' : 'them' }} as one of those from your CAD program first.
        </p>
        <template v-if="slicer && sliceable.length">
          <p
            v-if="!canAuto && slicerAsking"
            class="job-ready__asking"
            role="status"
            data-tid="job-ready-asking"
          >
            <v-progress-circular
              indeterminate
              size="16"
              width="2"
            />
            Getting Slice ready…
          </p>
          <button
            v-if="canAuto"
            type="button"
            class="cbtn cbtn--primary cbtn--wide job-ready__go"
            :disabled="!filament"
            :aria-describedby="aboutId"
            data-tid="job-ready-auto"
            @click="openInSlice(true)"
          >
            <frame-icon name="sparkle" />
            Auto slice
          </button>
          <button
            type="button"
            class="cbtn cbtn--wide"
            :class="{ 'cbtn--primary': !canAuto && !slicerAsking }"
            data-tid="job-ready-open-slice"
            @click="openInSlice(false)"
          >
            Open Slice
          </button>
          <p
            :id="aboutId"
            class="job-ready__about job-ready__about--dim"
          >
            {{ about }}
          </p>
        </template>
        <template v-else-if="sliceable.length">
          <a
            class="cbtn cbtn--primary cbtn--wide job-ready__go"
            :href="hostedSlicer"
            target="_blank"
            rel="noopener noreferrer"
            data-tid="job-ready-hosted-slicer"
          >
            Open slicer.muon3d.com
          </a>
          <p class="job-ready__about job-ready__about--dim">
            This printer doesn't have Slice yet. Drop {{ sliceable.length === 1 ? 'the model' : 'the models' }} there and slice {{ sliceable.length === 1 ? 'it' : 'them' }}, then bring the G-code back here.
          </p>
        </template>
        <button
          type="button"
          class="cbtn cbtn--wide"
          @click="close"
        >
          Close
        </button>
      </template>
    </div>
  </v-dialog>
</template>

<script lang="ts">
import { Component, Mixins, Watch } from 'vue-property-decorator'
import JobsMixin, { type JobFile } from '@/mixins/jobs'
import { EventBus } from '@/eventBus'
import { choiceNamed, type MaterialChoice } from '@/services/control/model'
import { isGcodeFile, jobTitle, parentFolder, readyChecks, type ReadyCheck } from '@/services/jobs/model'
import { muonSlicerRead } from '@/services/jobs/muon-slicer'
import type { AppFileWithMeta, FileBrowserEntry } from '@/store/files/types'
import { configuredSlicerLinkBase, slicerPresence } from '@/services/slicer-bridge/slicerUrl'
import FilamentChoice from './FilamentChoice.vue'
import { holdModels, isSlicerModel, MODELS_PREPARE_FEATURE } from '@/services/slicer-bridge/handover'
import { askSlicerFeatures, slicerFeatures } from '@/services/slicer-bridge/features'
import { filamentSaidBy } from '@/services/control/filament-record'

/**
 * After a file arrives, by drop or Upload. G-code: what it is, what to
 * know before it prints (what it was sliced for, its material, whether
 * the printer is free), and Print now or Add to queue. A model: the filament
 * to slice it for, then Auto slice, or Open Slice to set it up by hand. Both
 * open it in the slicer (services/slicer-bridge/handover.ts), which does all
 * the work and never starts a print: that is its own press there, with
 * Control's checks.
 */
@Component({ components: { FilamentChoice } })
export default class JobReadyDialog extends Mixins(JobsMixin) {
  open = false
  mode: 'gcode' | 'model' = 'gcode'
  filename = ''
  models: string[] = []
  /** The filament picked for these models, or null while nobody has picked one. */
  chosen: string | null = null
  aboutId = 'job-ready-auto-about'

  created () {
    EventBus.bus.$on('job-ready', this.showJob)
    EventBus.bus.$on('model-dropped', this.showModels)
  }

  beforeDestroy () {
    EventBus.bus.$off('job-ready', this.showJob)
    EventBus.bus.$off('model-dropped', this.showModels)
  }

  showJob (filename: string) {
    this.mode = 'gcode'
    this.filename = filename
    this.open = true
    this.loadFiles()
  }

  /** The model files dropped or picked: kept (not reactive) until Open Slice or the next drop. */
  modelFiles: readonly File[] = []

  showModels (files: File[]) {
    this.mode = 'model'
    this.modelFiles = Object.freeze([...files])
    this.models = files.map(f => f.name)
    this.chosen = null
    this.open = true
    this.askSlicer()
  }

  /** Finds out whether the slicer can slice by itself; the page may only learn that there is one after the drop. */
  @Watch('slicer')
  askSlicer () {
    if (this.open && this.mode === 'model' && this.slicer && this.sliceable.length) askSlicerFeatures()
  }

  /** Whether the slicer here takes models with a filament and slices them by itself: it says so before this offers it. */
  get canAuto (): boolean {
    return !!slicerFeatures.list?.includes(MODELS_PREPARE_FEATURE)
  }

  get slicerAsking (): boolean {
    return slicerFeatures.asking
  }

  /** What the buttons do, in a line under them. */
  get about (): string {
    if (!this.canAuto) return 'Nothing prints until you slice it and press Print.'
    if (!this.filament) return 'Choose the filament for Auto slice, or open Slice and set it up yourself.'
    return `Auto slice arranges ${this.sliceable.length === 1 ? 'it' : 'them'}, picks the settings and adds supports where they are needed. Nothing prints until you press Print.`
  }

  /** What the models are sliced for: the one picked, else the printer's own, which it may only say after the drop. */
  get filament (): string | null {
    const { loaded, name } = this.loadedFilament
    return this.chosen ?? (loaded ? name : null) ?? this.feedingName
  }

  /** Control's materials, and what is loaded when it is none of them ("PLA+"). */
  get filamentChoices (): MaterialChoice[] {
    const loaded = this.loadedMaterial
    return loaded && !choiceNamed(this.materialChoices, loaded.name) ? [loaded, ...this.materialChoices] : this.materialChoices
  }

  /**
   * What the printer has loaded, when there is filament in it and its material
   * is known. One picked in the slicer is only what the next file is for.
   */
  get loadedName (): string | null {
    const { loaded, name } = this.loadedFilament
    return loaded && filamentSaidBy(this.$store.state.printer?.printer?.save_variables?.variables) !== 'slicer' ? name : null
  }

  /** While a print runs and nobody has said what is loaded: what is feeding now, if Control offers it. */
  get feedingName (): string | null {
    return choiceNamed(this.materialChoices, this.printingWith?.name ?? null)?.name ?? null
  }

  /** The hosted slicer, told the filament and Auto for the next model dropped on it (muon3d-slicer docs/deep-link.md). */
  get hostedSlicer (): string {
    const url = new URL(configuredSlicerLinkBase())
    if (this.filament) {
      url.searchParams.set('filament', this.filament)
      url.searchParams.set('auto', '1')
    }
    return url.href
  }

  /** The models the slicer opens (STL, OBJ, 3MF), and the ones it can't (STEP). */
  get sliceable (): string[] {
    return this.models.filter(isSlicerModel)
  }

  get unsliceable (): string[] {
    return this.models.filter(name => !isSlicerModel(name))
  }

  /**
   * Open Slice: the models it opens go with it (KAN-2191), and /slice hands
   * them to the slicer once it is welcomed, with the filament chosen here and,
   * for Auto slice (`auto`), word to prepare and slice them. Too many or too
   * large to hand over: the person is told which, and stays here.
   */
  openInSlice (auto: boolean) {
    if (auto && !this.filament) return
    const how = this.filament ? { filament: this.filament, auto } : null
    const problem = holdModels(this.modelFiles.filter(f => isSlicerModel(f.name)), how)
    if (problem) {
      EventBus.$emit(problem, { type: 'warning', timeout: 10000 })
      return
    }
    this.modelFiles = []
    this.close()
    this.$router.push(this.slicePath).catch(() => {})
    // Already on /slice: the open page takes them now.
    EventBus.bus.$emit('models-held')
  }

  close () {
    this.open = false
  }

  /** The file, once the printer lists it with what the slicer wrote. */
  get job (): JobFile | null {
    const entries = this.$store.getters['files/getDirectory'](this.jobDirectory) as FileBrowserEntry[] | undefined
    const name = this.filename.slice(this.filename.lastIndexOf('/') + 1)
    const file = entries?.find((entry): entry is AppFileWithMeta => entry.type === 'file' && entry.filename === name && isGcodeFile(entry.filename))
    return file ? this.toJobFile(file) : null
  }

  get jobDirectory (): string {
    const folder = parentFolder(this.filename)
    return folder ? `${this.root}/${folder}` : this.root
  }

  get listPath (): string {
    return this.jobDirectory
  }

  get wantsListing (): boolean {
    return this.open && this.mode === 'gcode'
  }

  /** The folder answered (not still being asked again) and the file is not in it. */
  get listedMissing (): boolean {
    return this.listLoaded && !this.listBusy && !this.job
  }

  /** The folder answered with nothing in it. */
  get listEmpty (): boolean {
    const entries = this.$store.getters['files/getDirectory'](this.jobDirectory) as FileBrowserEntry[] | undefined
    return !!entries && entries.every(e => e.type === 'directory' && e.name === '..')
  }

  @Watch('job')
  onJob (job: JobFile | null) {
    // The printer reads the slicer's notes a moment after the upload.
    if (job && !job.facts && this.open) window.setTimeout(() => this.loadFiles(), 1500)
  }

  get checks (): ReadyCheck[] {
    if (!this.job) return []
    const muon = muonSlicerRead(this.job.path, this.job.modified)
    return readyChecks(this.job.file, this.job.filename, this.loadedFilament, this.printerName, this.busy, muon.info, muon.reading)
  }

  get printingTitle (): string {
    return this.jobFile ? jobTitle(this.jobFile) : ''
  }

  titleOf (filename: string): string {
    return jobTitle(filename)
  }

  get slicer (): boolean {
    return slicerPresence.state === 'present'
  }

  get slicePath (): string {
    return this.pagePath('/slice')
  }

  async go () {
    if (!this.job) return
    const job = this.job
    this.close()
    if (this.busy) await this.addToQueue(job)
    else await this.printAgain(job.path)
  }
}
</script>

<style lang="scss" scoped>
  .job-ready {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 20px;
    border-radius: 26px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
  }

  .job-ready__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;

    h2 {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      margin: 0;
      overflow: hidden;
      font-size: 17px;
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    button {
      display: inline-flex;
      color: var(--m3d-text-muted);
    }
  }

  .job-ready__picture {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 220px;
    border-radius: 18px;
    background: radial-gradient(100% 100% at 50% 35%, #2f3133 0%, #1f2022 70%);
    color: var(--m3d-text-subtle);

    img {
      width: 80%;
      height: 80%;
      object-fit: contain;
    }
  }

  .job-ready__title {
    font-size: 20px;
  }

  .job-ready__facts {
    margin-top: -8px;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .job-ready__checks {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
    list-style: none;
    font-size: 13px;

    li {
      display: flex;
      align-items: center;
      gap: 8px;

      .v-icon {
        color: var(--m3d-success) !important;
      }
    }
  }

  .job-ready__check--warn .v-icon {
    color: var(--m3d-warning) !important;
  }

  .job-ready__go {
    height: 48px;
  }

  // Where Auto slice comes, so nothing moves under the pointer when it does.
  .job-ready__asking {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    height: 48px;
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .job-ready__about {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .job-ready__about--dim {
    color: var(--m3d-text-subtle);
    font-size: 12px;
  }
</style>

<style lang="scss">
  .v-dialog.job-ready__dialog {
    overflow: visible;
    box-shadow: none;
  }
</style>
