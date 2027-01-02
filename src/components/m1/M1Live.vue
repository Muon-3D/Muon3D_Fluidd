<template>
  <stage-still
    class="m1-live"
    :class="{ 'm1-live--on': shown, 'm1-live--still': !viewerSettings.animate }"
    :state="stillState"
    :shift="shift"
    data-tid="m1-live"
    :data-live="shown ? 'on' : 'off'"
    :data-state-source="stateSource"
    :data-fan-fault="!machine.heard ? '' : machine.fanFault ? 'yes' : 'no'"
    :data-part-fan="machine.fan === 'unknown' ? '' : Math.round(machine.fan * 100)"
    :data-show-model="showModel ? 'on' : 'off'"
    :data-detail="viewerSettings.detail"
    :data-glass="viewerSettings.glass"
    :data-animations="viewerSettings.animate ? 'on' : 'off'"
  >
    <div
      v-if="live"
      ref="slot"
      class="m1-live__slot"
      :title="shown ? 'Drag to turn it; double-click to put it back' : undefined"
      aria-hidden="true"
    />
    <m1-parts
      v-if="partsShown"
      :viewer="viewer"
      :canvas="canvas"
      :stage-state="state"
      @select="$emit('select-part', $event)"
      @screen="$emit('screen', $event)"
    >
      <template #status>
        <slot name="status" />
      </template>
    </m1-parts>
    <span
      v-if="shown && oldWords"
      class="m1-live__old"
      data-tid="m1-old"
    >{{ oldWords }}</span>
    <span
      v-if="!shown && stillState === 'offline'"
      class="m1-live__old"
      data-tid="m1-still-status"
    >{{ machine.activity === 'stopped' ? 'Stopped · not live' : 'Not live' }}</span>
    <p
      class="m1-live__said"
      aria-live="polite"
      data-tid="m1-said"
    >
      {{ said }} {{ screen.heatLabel }}
    </p>
  </stage-still>
</template>

<script lang="ts">
import { heaterWord, liveHeater } from '@/services/heater'
import { Component, Mixins, Prop, Watch } from 'vue-property-decorator'
import MaintenanceMixin from '@/mixins/maintenance'
import StageStill from '@/components/printers/StageStill.vue'
import M1Parts from './M1Parts.vue'
import { Waits } from '@/globals'
import { claimLiveView } from '@/services/m1-3d/live-slot'
import { built, canDrawWebgl, loadViewer, newCanvas, park, prebuild, takeParked, viewerKey } from '@/services/m1-3d/parked'
import { liveSyncFor, type LiveSync } from '@/services/m1-3d/live-sync'
import { screenFrom, type LedStrip, type ScreenState } from '@/services/m1-3d/live-state'
import { homingEnds } from '@/services/m1-3d/homing-glide'
import type { MotionPath } from '@/services/m1-3d/motion'
import { modelPose, samePose, type ModelPose } from '@/services/m1-3d/pose'
import { onHeadOrder } from '@/services/control/head-orders'
import { savedMaterialName } from '@/services/control/model'
import { machineState, type Axis, type MachineState, type Mesh } from '@/services/m1-3d/look/clips/state'
import { LIST_COMES_S, meshSeen, SEEN_S } from '@/services/m1-3d/mesh-run'
import { shakingSeen, TUNING_SILENT_S } from '@/services/m1-3d/tuning-run'
import { tuningSettings } from '@/services/m1-3d/tuning-slide'
import { planFrom, type MeshPlan } from '@/services/maintenance/live-probe'
import { partColour, segmentsDone, type Toolpath } from '@/services/m1-3d/toolpath'
import type { DrawnState, M1Viewer } from '@/services/m1-3d/m1-viewer'
import { modelAnimates, modelDetail, modelGlass, type ModelDetail, type ModelGlass } from '@/services/m1-3d/render-options'
import { modelSettings } from '@/services/m1-3d/device-settings'
import type { ThumbState } from '@/components/ui/PrinterThumb.vue'
import { beginDownload, cancelDownload, downloading } from '@/services/gcode-preview/download'
import { readPart } from '@/services/gcode-preview/reader'
import { currentPrinterGeneration } from '@/services/printer-pages/generation'
import { httpClientActions } from '@/api/httpClientActions'
import { cloudState } from '@/services/muon-cloud/state'
import { activeSlug } from '@/services/printer-pages'
import { bannerVisible } from '@/services/updates/model'
import { updateWatch } from '@/services/updates/watch'
import { afterFirstPaint } from '@/services/startup/idle'

/** The printer each viewer follows. Not data: Vue mustn't walk either. */
const followed = new WeakMap<object, LiveSync>()
/** Per view: the clip each part is playing (M1Live.markDrawn). */
const playingByView = new WeakMap<object, Record<string, string>>()

/** The biggest file the stage loads into the G-code preview by itself (the preview keeps every move as an object). */
const AUTO_LOAD_BYTES = 16 * 1024 * 1024
/**
 * Bigger files are read for the part alone (`toolpathFromGcode`), up to
 * this on this network and a third of it through Muon3D: without the file
 * the stage could only lay the part from the moment it opened.
 */
const PART_ONLY_BYTES = 96 * 1024 * 1024
/** The spine's and the lever's moves as those of the column they are in one (data-column). */
const COLUMN_MOVES: Record<string, string> = { 'spine:fold': 'remove', 'spine:unfold': 'fit', 'lever:open': 'unlock', 'lever:close': 'lock' }
/** The graphics gone twice within this long: the picture stays. */
const LOST_AGAIN_MS = 60_000
/** A print's part stays drawn in these states too: it is still on the plate. */
const PART_STATES = ['printing', 'paused', 'complete', 'cancelled', 'error']

/**
 * The M1 on its stage, live: the photoreal model in step with the printer.
 * The head and the bed move as the printer's own motion reports say, four
 * times a second, and between reports as the file being printed (or the
 * way the head was going) says they must (live-sync.ts), so the model moves
 * smoothly and where the printer is. The part grows under the nozzle; a
 * purge or a macro's extrusion leaves its line; each touch of the plate
 * leaves a mark coloured by the height it found; the LED strips show their
 * pixels; and the base's screen shows what the printer's panel shows.
 *
 * The part comes from the job's file, from its first byte, so a print
 * opened part-way through shows all that is already printed. While
 * printing, the stage loads a file under 16 MB into Fluidd's G-code
 * preview (on this network or through Muon3D), and reads a bigger one for
 * the part alone; the reports lay the part only until the file is in. A still
 * picture of the machine shows until the live one has drawn, and stays when
 * the browser can't draw it, when another live M1 is on screen, or while this
 * one is scrolled away. When the printer can't be reached any more, the live
 * one stays as it was last seen, pale (look/clips).
 */
@Component({ components: { StageStill, M1Parts } })
export default class M1Live extends Mixins(MaintenanceMixin) {
  @Prop({ type: String, default: 'idle' })
  readonly state!: ThumbState

  /** Moves the machine left by this share of the stage, to clear a card on the right. */
  @Prop({ type: Number, default: 0 })
  readonly shift!: number

  /** Lets a person point at the plate, toolhead, filament and screen (M1Parts); the Overview turns it on. */
  @Prop({ type: Boolean, default: false })
  readonly parts!: boolean

  /** Whether this view holds the live M1 and has a canvas for it. */
  live = false
  /** Whether the model has drawn, so the picture can go. */
  shown = false

  viewer: M1Viewer | null = null
  canvas: HTMLCanvasElement | null = null
  giveBack: (() => void) | null = null
  visible = false
  observer: IntersectionObserver | null = null
  stopReports: (() => void) | null = null
  stopOrders: (() => void) | null = null
  reducedMotionQuery: MediaQueryList | null = null
  reducedMotionListener: ((event: MediaQueryListEvent) => void) | null = null
  /** The system's prefers-reduced-motion, the animations' default. */
  reducedMotion = false
  /** What the viewer on the stage was built with (see viewerKey). */
  heldKey = ''

  /** The print drawn, built from the preview once per file; frozen, so Vue leaves it alone. */
  printPath: Readonly<Toolpath> | null = null
  /** The same file as moves to follow the head along; frozen too. */
  motionPath: Readonly<MotionPath> | null = null
  printPathFor = ''
  loadingFor = ''
  jobRequest: AbortController | null = null
  jobWorker: Worker | null = null
  readingPart = false
  /** A job whose part was read straight from its file, too big for the preview. */
  partOnlyFor = ''

  /** The last pose and report passed on, so an unchanged one draws nothing. */
  lastPose: ModelPose | null = null
  lastReport = ''

  /** The axis that is seen to be homed. */
  homingNow: MachineState['homing'] = 'none'

  /** The last change of the machine in words, for a screen reader. */
  said = ''

  /** The marks on the plate, kept a while after the touching ends. */
  meshPlanAt = 0
  meshTick = 0
  meshTimer = 0
  shakingTimer = 0

  /** Set on destroy so an idle callback still owed does nothing (KAN-525). */
  gone = false
  /** When the graphics were last lost for good. */
  lostAt = -Infinity
  /** Lost twice within a minute, or none can draw here: the still picture stays. */
  givenUp = false
  /** Set once the view has been seen and the app has painted; nothing loads the viewer before. */
  armed = false

  /** This printer's sync, which outlives the view. Not data: Vue mustn't walk it. */
  sync (): LiveSync {
    return liveSyncFor(activeSlug() ?? (this.$store.state.config.apiUrl as string) ?? '')
  }

  /** Whether the interactive part chips are mounted over the stage. */
  get partsShown (): boolean {
    return this.parts && this.shown && this.state !== 'offline'
  }

  @Watch('partsShown', { immediate: true })
  onPartsShown (shown: boolean) {
    this.$emit('parts-shown', shown)
  }

  /** Settings › G-code preview and 3D › Show the 3D printer; off, the stage shows its picture. */
  get showModel (): boolean {
    return modelSettings.show
  }

  get viewerSettings (): { detail: ModelDetail, glass: ModelGlass, animate: boolean } {
    return {
      detail: modelDetail(modelSettings.detail),
      glass: modelGlass(modelSettings.glass),
      animate: modelAnimates(modelSettings.animations, this.reducedMotion)
    }
  }

  /** The print so far on the model's plate, unless Settings turned that off. */
  get shownPrintPath (): Readonly<Toolpath> | null {
    return modelSettings.printGrowing ? this.printPath : null
  }

  /** The still picture looks from lower down when the live view will: while a print runs, and when one still hangs there. */
  get stillState (): ThumbState {
    if (this.oldWords) return 'offline'
    return this.state === 'idle' && this.shownPrintPath?.count ? 'printing' : this.state
  }

  @Watch('shownPrintPath')
  onShownPrintPath () {
    this.viewer?.setPrint(this.shownPrintPath, this.partColour)
  }

  @Watch('viewerSettings')
  onViewerSettings (settings: { animate: boolean }) {
    this.sync().clips.reducedMotion = !settings.animate
    this.viewer?.wake()
  }

  @Watch('showModel')
  onShowModel (show: boolean) {
    if (show) this.wake()
    else this.stop()
  }

  get pose (): ModelPose {
    return modelPose({
      position: this.position,
      homed: this.homedAxes,
      lights: this.hasLights && this.lightsValue > 0,
      progress: (this.$store.getters['printer/getPrintProgress'] as number) * 100
    })
  }

  get printState (): string {
    return (this.$store.state.printer.printer.print_stats?.state as string | undefined) ?? ''
  }

  /** Where the machine's state is read from: the printer's own state machine, or its sensors one by one. Nothing before its first status. */
  get stateSource (): string | undefined {
    if (this.$store.state.socket.acceptingNotifications !== true) return undefined
    return this.$store.state.printer.printer.m1_machine?.conditions ? 'm1_machine' : 'sensors'
  }

  /** The machine as the printer reports it, for the clips (look/clips/state.ts). */
  get heaterReadings () {
    return { nozzle: liveHeater(this.$store, 'extruder'), bed: liveHeater(this.$store, 'heater_bed') }
  }

  get machine (): MachineState {
    const mesh = this.meshNow
    return machineState({
      readings: this.heaterReadings,
      printer: this.$store.state.printer.printer,
      arrived: this.$store.state.socket.acceptingNotifications === true,
      online: this.socketConnected,
      ready: this.klippyReady,
      updating: this.screen.status === 'updating',
      homing: this.homingNow,
      touches: this.probeTouches.filter(t => t.kind === 'touch').map(({ x, y, z }) => ({ x, y, z, homing: !mesh })),
      mesh,
      shaking: this.shakingNow,
      colour: this.loadedColour ? parseInt(this.loadedColour.slice(1), 16) : null,
      material: savedMaterialName(this.$store.state.printer.printer.save_variables?.variables),
      prompt: this.$store.state.console.promptDialog?.open ? this.$store.state.console.promptDialog.title : null
    })
  }

  /** The list of places the printer has published for its measurement. */
  get meshPlan (): MeshPlan | null {
    return planFrom(this.$store.state.printer.printer['gcode_macro _BED_MESH_PLAN']?.points)
  }

  @Watch('meshPlan')
  onMeshPlan (now: MeshPlan | null, before: MeshPlan | null) {
    if (JSON.stringify(now) !== JSON.stringify(before)) this.meshPlanAt = Date.now() / 1000
  }

  /** The bed measurement, only while it really runs (mesh-run.ts). `meshTick`: looked at again although nothing was reported. */
  get meshNow (): Mesh | null {
    const printer = this.$store.state.printer.printer
    const settings = printer.configfile?.settings
    return this.meshTick < 0
      ? null
      : meshSeen({
        lines: this.$store.state.console.console,
        plan: this.meshPlan,
        planAt: this.meshPlanAt,
        busy: printer.idle_timeout?.state === 'Printing',
        asked: this.measuring,
        apart: Number((settings?.load_cell_probe ?? settings?.probe)?.samples_tolerance) || 0.1,
        now: Date.now() / 1000
      })
  }

  @Watch('meshNow')
  onMeshNow (now: Mesh | null) {
    clearTimeout(this.meshTimer)
    if (now) this.meshTimer = window.setTimeout(() => { this.meshTick++ }, (now.over ? SEEN_S : LIST_COMES_S) * 1000 + 300)
  }

  /** The resonance being tuned, for as long as the printer says so (tuning-run.ts). */
  get shakingNow (): MachineState['shaking'] {
    return this.meshTick < 0 ? null : shakingSeen(this.$store.state.console.console, this.$store.state.printer.printer.idle_timeout?.state === 'Printing', Date.now() / 1000)
  }

  @Watch('shakingNow')
  onShakingNow (now: MachineState['shaking']) {
    clearTimeout(this.shakingTimer)
    if (now) this.sync().tuning.settings = tuningSettings(this.$store.state.printer.printer.configfile?.settings?.resonance_tester)
    if (now) this.shakingTimer = window.setTimeout(() => { this.meshTick++ }, TUNING_SILENT_S * 1000 + 1300)
  }

  /** The axes a homing under way is about: what was asked for here; one the printer says it is in by itself may be about them all. */
  get homingAxes (): Axis[] {
    if (this.hasWait([Waits.onHomeAll]) || this.meshRun?.progress.phase === 'homing') return ['x', 'y', 'z']
    const axes: Axis[] = []
    if (this.hasWait([Waits.onHomeXY, Waits.onHomeX])) axes.push('x')
    if (this.hasWait([Waits.onHomeXY, Waits.onHomeY])) axes.push('y')
    if (this.hasWait([Waits.onHomeZ])) axes.push('z')
    if (!axes.length && this.$store.state.printer.printer.homing_scope?.in_scope === true) return ['x', 'y', 'z']
    return axes
  }

  /** The head and the plate glide through a homing; the ends come from the printer's own configuration (homing-glide.ts). */
  @Watch('homingAxes')
  onHomingAxes (now: Axis[]) {
    const sync = this.sync()
    sync.setHoming(now, homingEnds(this.$store.state.printer.printer.configfile?.settings), performance.now())
    this.homingNow = sync.homing.now
    this.viewer?.wake()
  }

  /**
   * What the picture shows is no longer what the machine does: nothing is heard from it, or its firmware has stopped. Said in
   * words on the picture, since paleness alone is easily missed, and tells nothing to somebody who sees little of colour.
   */
  get oldWords (): string {
    const { heard, activity } = this.machine
    if (activity === 'stopped') return 'Stopped · as last seen'
    return this.state === 'offline' || !heard || activity === 'unknown' || activity === 'offline' ? 'Not live · as last seen' : ''
  }

  /** The stage around it must not call it live either. */
  @Watch('oldWords', { immediate: true })
  onOldWords (words: string) {
    this.$emit('old', !!words)
  }

  @Watch('machine', { immediate: true })
  onMachine (machine: MachineState) {
    const sync = this.sync()
    sync.clips.reducedMotion = !this.viewerSettings.animate
    sync.setMachine(machine, performance.now())
    this.said = sync.clips.words
    this.viewer?.wake()
  }

  mounted () {
    this.sync().setPose(this.pose)
    this.reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null
    this.reducedMotion = this.reducedMotionQuery?.matches ?? false
    this.reducedMotionListener = event => {
      this.reducedMotion = event.matches
      this.viewer?.wake()
    }
    if (this.reducedMotionQuery?.addEventListener) {
      this.reducedMotionQuery.addEventListener('change', this.reducedMotionListener)
    } else {
      this.reducedMotionQuery?.addListener?.(this.reducedMotionListener)
    }
    this.stopOrders = onHeadOrder(order => {
      this.sync().order(order, performance.now())
      this.viewer?.wake()
    })
    this.stopReports = this.$store.subscribeAction({
      after: action => {
        if (action.type === 'printer/onFastNotifyStatusUpdate' && action.payload?.key === 'motion_report') this.report()
      }
    })
    if (typeof IntersectionObserver === 'undefined') return
    // The observer is cheap and starts at once; the viewer build waits for
    // the view's first intersect AND the app's first paint — building it
    // earlier cost seconds on the frame the overview first draws (KAN-525).
    // canDrawWebgl is part of that cost too: it makes a WebGL context, and
    // that stalls the frame it runs in, so it waits here as well.
    this.observer = new IntersectionObserver(entries => {
      this.visible = entries.some(e => e.isIntersecting)
      if (this.visible && !this.armed) {
        afterFirstPaint(() => {
          if (this.gone || !canDrawWebgl()) return
          this.armed = true
          if (this.showModel) prebuild()
          this.wake()
        })
      }
      this.wake()
    })
    this.observer.observe(this.$el)
    document.addEventListener('visibilitychange', this.wake)
  }

  beforeDestroy () {
    this.gone = true
    // A change of colour while nobody watches has no place in the print that is known.
    this.sync().unseen()
    this.stopReports?.()
    this.stopOrders?.()
    if (this.reducedMotionListener) {
      if (this.reducedMotionQuery?.removeEventListener) {
        this.reducedMotionQuery.removeEventListener('change', this.reducedMotionListener)
      } else {
        this.reducedMotionQuery?.removeListener?.(this.reducedMotionListener)
      }
    }
    this.reducedMotionQuery = null
    this.reducedMotionListener = null
    this.observer?.disconnect()
    document.removeEventListener('visibilitychange', this.wake)
    clearTimeout(this.meshTimer)
    clearTimeout(this.shakingTimer)
    this.stop()
  }

  /** Starts the live M1 when it can show (on screen, the printer there), and draws only while it shows. */
  wake () {
    if (!this.armed) return
    // A printer that was there and is gone stays on the stage as it was; one that never answered has only its picture.
    const showing = this.visible && this.showModel && (this.state !== 'offline' || this.shown) && !document.hidden
    this.follow()
    this.viewer?.setActive(showing)
    if (showing && !this.live) this.start()
  }

  async start () {
    if (!this.armed || !this.showModel || this.givenUp) return
    this.live = true
    this.giveBack = claimLiveView(() => this.stop())
    try {
      await built()
      let held = takeParked()
      if (!held) {
        const { createViewer } = await loadViewer()
        await this.$nextTick()
        if (!this.live || !this.$refs.slot) return
        const canvas = newCanvas()
        ;(this.$refs.slot as HTMLElement).appendChild(canvas)
        held = { viewer: createViewer(canvas), canvas, key: viewerKey() }
      } else {
        await this.$nextTick()
        const slot = this.$refs.slot as HTMLElement | undefined
        if (!this.live || !slot) {
          park(held)
          return
        }
        slot.appendChild(held.canvas)
      }
      const { viewer, canvas } = held
      this.canvas = canvas
      this.heldKey = held.key
      viewer.setActive(true)
      viewer.restyle()
      const showAgain = () => {
        viewer.onFrame = () => {
          this.shown = true
          viewer.onFrame = null
        }
      }
      showAgain()
      // What it drew last is no longer now: its still picture says nothing about the printer, so that stands there until it is.
      viewer.onStall = () => {
        this.shown = false
        showAgain()
      }
      viewer.setShift(this.shift)
      viewer.onDraw = drawn => this.markDrawn(drawn)
      viewer.onGone = forGood => this.lost(forGood)
      this.viewer = viewer
      this.sync().setPose(this.pose)
      this.lastReport = ''
      this.report()
      this.follow()
      this.onPrintFile()
      this.onScreen(this.screen)
      this.onLeds()
      viewer.setArriving(this.linesArriving)
    } catch (e) {
      console.warn('[m1] the live M1 could not start; showing its picture', e)
      this.stop()
    }
  }

  /**
   * The live M1 can draw no more: its still picture shows again, and another is started. If that one is lost within a minute
   * as well, or none could draw here, the still picture stays for as long as this page is open.
   */
  lost (forGood = false) {
    // A software renderer can refuse the canvas before the HTTP adapter even
    // starts. The open printer page still owns the job and its preview.
    this.releaseViewer()
    if (forGood || performance.now() - this.lostAt < LOST_AGAIN_MS) {
      this.givenUp = true
      return
    }
    this.lostAt = performance.now()
    this.wake()
  }

  /** The live M1 follows the printer this page is about; another one's place and parts are simply there. */
  follow () {
    const sync = this.sync()
    if (!this.viewer || followed.get(this.viewer) === sync) return
    followed.set(this.viewer, sync)
    this.viewer.follow(sync)
  }

  stop () {
    this.cancelJob()
    this.releaseViewer()
  }

  /** Lets the live M1 go, parking it for the next view. */
  releaseViewer () {
    const viewer = this.viewer
    const canvas = this.canvas
    if (viewer) {
      viewer.onDraw = viewer.onGone = viewer.onStall = null
      followed.delete(viewer)
    }
    this.viewer = null
    this.canvas = null
    this.live = false
    this.shown = false
    this.giveBack?.()
    this.giveBack = null
    if (viewer && canvas) park({ viewer, canvas, key: this.heldKey })
  }

  /**
   * Marks what was drawn on the stage's element, for tests and for whoever looks: each clip under its name (data-plate,
   * data-toolhead...), its state once it has settled and its move while it runs; data-column is the spine and its lever in
   * one. data-played lists the last moves started ("plate:remove", newest last), so a test can see a clip ran even when a
   * slow renderer draws none of its frames. Places are px from the canvas's top left. Written straight to the element, not
   * through Vue, since it runs every frame.
   */
  markDrawn ({ clips, look, colour, headSee, phi, nozzle, knob, strand }: DrawnState) {
    const el = this.$el as HTMLElement | undefined
    if (!el?.dataset) return
    const at = (p: { x: number, y: number }) => `${p.x},${p.y}`
    const marks: Record<string, string> = {
      spool: look.spool ? 'on' : 'off',
      filamentColour: `#${colour.toString(16).padStart(6, '0')}`,
      // How solid the toolhead and rail are drawn (1 solid; about 0.1 while the camera looks at the screen).
      headSee: headSee.toFixed(2),
      cameraPhi: phi.toFixed(3),
      nozzle: nozzle ? at(nozzle) : '',
      // The knob: how far the page has turned it, how far off its rest it is drawn, its rim outside the screen's disc, how often it was pressed and the deepest it went in (mm).
      knob: knob.angle.toFixed(2),
      knobDrawn: knob.drawn.toFixed(3),
      knobPushed: knob.pushed ? 'on' : 'off',
      knobAt: at(knob),
      knobRim: at(knob.rim),
      knobPresses: String(knob.presses),
      knobPeak: knob.peak.toFixed(2),
      strandEnd: at(strand),
      strandHole: at(strand.hole)
    }
    const moves: Record<string, string | null> = {}
    for (const [name, { state, move }] of Object.entries(clips)) {
      marks[name] = move ?? state
      moves[name] = move
    }
    if (clips.spine && clips.lever) {
      moves.column = COLUMN_MOVES[`spine:${clips.spine.move}`] ?? COLUMN_MOVES[`lever:${clips.lever.move}`] ?? null
      marks.column = moves.column ?? (clips.spine.state === 'folded' ? 'absent' : clips.lever.state === 'open' ? 'unlocked' : 'locked')
    }
    for (const [name, move] of Object.entries(moves)) {
      if (!move) {
        delete this.playing[name]
        continue
      }
      if (this.playing[name] === move) continue
      this.playing[name] = move
      const played = (el.dataset.played ?? '').split(' ').filter(Boolean)
      played.push(`${name}:${move}`)
      el.dataset.played = played.slice(-24).join(' ')
    }
    for (const [key, value] of Object.entries(marks)) {
      if (el.dataset[key] !== value) el.dataset[key] = value
    }
  }

  /** The clip each part is playing now, so a clip is listed in data-played once per start. Kept out of Vue. */
  get playing (): Record<string, string> {
    let p = playingByView.get(this)
    if (!p) playingByView.set(this, p = {})
    return p
  }

  // -- where the head and the bed are ----------------------------------------

  @Watch('pose')
  onPose (pose: ModelPose) {
    if (samePose(this.lastPose, pose)) return
    this.lastPose = pose
    this.sync().setPose(pose)
    this.viewer?.wake()
  }

  /** A motion report: where the head is now, how fast it and the filament are going. */
  report () {
    const printer = this.$store.state.printer.printer
    const motion = printer.motion_report
    const live = motion?.live_position as number[] | undefined
    if (!Array.isArray(live) || live.length < 3) return
    const velocity = (motion.live_velocity as number | undefined) ?? 0
    const extruderVelocity = (motion.live_extruder_velocity as number | undefined) ?? 0
    const key = `${live[0]},${live[1]},${live[2]},${velocity},${extruderVelocity}`
    if (key === this.lastReport) return
    this.lastReport = key
    const end = printer.toolhead?.position as number[] | undefined
    const sync = this.sync()
    sync.observe({
      at: performance.now(),
      live: [live[0], live[1], live[2]],
      velocity,
      extruderVelocity,
      target: Array.isArray(end) && end.length >= 3 ? [end[0], end[1], end[2]] : [live[0], live[1], live[2]],
      speedFactor: (printer.gcode_move?.speed_factor as number | undefined) ?? 1,
      filePosition: this.printState === 'printing' ? (printer.virtual_sdcard?.file_position as number | undefined) ?? null : null
    })
    this.homingNow = sync.homing.now
    this.viewer?.wake()
  }

  // -- the print -------------------------------------------------------------

  /** The job's file, from the G-code root, while its part is on the plate. */
  get jobPath (): string {
    if (!PART_STATES.includes(this.printState)) return ''
    return (this.$store.state.printer.printer.print_stats?.filename as string | undefined) ?? ''
  }

  /** The file Fluidd's G-code preview holds, parsed. */
  get previewPath (): string {
    if (this.$store.state.gcodePreview.parserWorker) return ''
    const file = this.$store.getters['gcodePreview/getFile'] as { filename: string, path?: string } | undefined
    if (!file) return ''
    return file.path ? `${file.path}/${file.filename}` : file.filename
  }

  get filePosition (): number {
    return (this.$store.state.printer.printer.virtual_sdcard?.file_position as number | undefined) ?? 0
  }

  /** Builds the job's print once the preview holds its file, and asks for the file when it can. */
  @Watch('jobPath', { immediate: true })
  @Watch('previewPath')
  onPrintFile () {
    if (this.loadingFor && this.loadingFor !== this.jobPath) this.cancelJob()
    if (this.printPathFor !== this.jobPath) {
      this.printPath = null
      this.motionPath = null
      this.printPathFor = ''
      this.partOnlyFor = ''
    }
    if (this.jobPath && this.previewPath === this.jobPath) {
      const paths = this.$store.state.gcodePreview.paths
      if (paths) {
        this.printPath = paths.print
        this.motionPath = paths.motion
        this.printPathFor = this.jobPath
      }
    } else if (this.jobPath && this.printPathFor !== this.jobPath) {
      this.loadJob()
    }
    this.drawPrint()
  }

  cancelJob () {
    cancelDownload(this.$store.state.gcodePreview, this)
    this.jobRequest = null
    this.readingPart = false
    this.loadingFor = ''
    if (this.jobWorker) this.$store.dispatch('gcodePreview/terminateParserWorker', this.jobWorker)
    this.jobWorker = null
  }

  @Watch('$store.state.gcodePreview.parserWorker')
  onReaderChanged (worker: Worker | null) {
    if (this.jobWorker && this.jobWorker !== worker) {
      this.jobWorker = null
      this.loadingFor = ''
    }
  }

  /** The renderer receives the same paths as before. Only the reader owns the bytes. */
  async loadJob () {
    const file = this.$store.state.printer.printer.current_file as { filename?: string, path?: string, size?: number } | undefined
    const job = this.jobPath
    // Metadata can arrive after the viewer has fallen back to its still picture.
    if (!this.live && (!this.givenUp || this.gone || !this.showModel || this.state === 'offline')) return
    if (!job || this.loadingFor === job || this.partOnlyFor === job) return
    if (this.printState !== 'printing' && this.printState !== 'paused') return
    if (!file?.filename || !file.size) return
    const state = this.$store.state.gcodePreview
    if (state.parserWorker || downloading(state)) return
    if (file.size > (cloudState.activePrinterId ? PART_ONLY_BYTES / 3 : PART_ONLY_BYTES)) return
    const slash = job.lastIndexOf('/')
    const path = job.slice(0, Math.max(0, slash))
    const filename = job.slice(slash + 1)
    if (file.filename.includes('/') ? file.filename !== job : file.filename !== filename || (file.path ?? path) !== path) return
    const generation = currentPrinterGeneration()
    const api = this.$store.state.config.apiUrl
    const { request, finish } = beginDownload(state, this)
    const { signal } = request
    this.jobRequest = request
    this.loadingFor = job
    const current = () => !signal.aborted && this.jobPath === job &&
      generation === currentPrinterGeneration() && api === this.$store.state.config.apiUrl
    try {
      const response = await httpClientActions.serverFilesGet<ArrayBuffer>(`gcodes/${job}`, { responseType: 'arraybuffer', signal })
      if (!current() || !response?.data || state.parserWorker || this.previewPath === job) return
      if (file.size > AUTO_LOAD_BYTES) {
        this.readingPart = true
        const print = await readPart(response.data, signal)
        if (!print || !current()) return
        this.printPath = print
        this.motionPath = null
        this.printPathFor = job
        this.partOnlyFor = job
        this.drawPrint()
      } else {
        finish()
        this.$store.dispatch('gcodePreview/loadGcode', { file: { ...file, path, filename }, gcode: response.data })
        this.jobWorker = state.parserWorker
      }
    } catch {
      if (current()) console.warn('[m1] the print could not be read')
    } finally {
      finish()
      if (this.jobRequest === request) {
        this.jobRequest = null
        this.readingPart = false
        if (!this.jobWorker) this.loadingFor = ''
      }
    }
  }

  /** The job's file once its metadata has come: a print that starts gets it a moment after its name. */
  get jobFileKnown (): string {
    const file = this.$store.state.printer.printer.current_file as { filename?: string, size?: number } | undefined
    return file?.filename && file.size ? `${file.filename}:${file.size}` : ''
  }

  @Watch('jobFileKnown')
  onJobFileKnown (known: string) {
    if (known) this.onPrintFile()
  }

  /**
   * The filament's colour: the one set for what's loaded (Overview, Control
   * or the slicer, kept on the printer as muon_material_colour), since that is
   * what is in the nozzle; else the file's slicer settings.
   */
  get partColour (): number {
    if (this.loadedColour) return parseInt(this.loadedColour.slice(1), 16)
    const metadata = this.$store.state.printer.printer.current_file as Record<string, unknown> | undefined
    return partColour(metadata?.filament_colors ?? metadata?.filament_colour)
  }

  @Watch('partColour')
  onPartColour () {
    this.drawPrint()
  }

  /**
   * A file is being read: its lines come to this page in a moment, and it needs the processor for them. Not while the file is
   * only on its way over the network: that can take long, or never end, and costs the page nothing.
   */
  get linesArriving (): boolean {
    return this.readingPart || !!this.$store.state.gcodePreview.parserWorker
  }

  @Watch('linesArriving')
  onLinesArriving (on: boolean) {
    this.viewer?.setArriving(on)
  }

  drawPrint () {
    // A finished print is followed no longer: all of it is on the plate.
    this.sync().setPath(this.printState === 'complete' ? null : this.motionPath)
    this.onFilePosition()
    this.viewer?.setPrint(this.shownPrintPath, this.partColour)
  }

  @Watch('filePosition')
  onFilePosition () {
    // Only a changed count changes the picture: a status update that leaves it alone asks for no frame (a frame costs seconds on a CPU-only GL).
    if (this.sync().setFileDone(this.printPath ? segmentsDone(this.printPath, this.filePosition) : 0)) this.viewer?.wake()
  }

  /** The filament used so far, mm, as Klipper counts it: the spool turns by it. */
  get filamentUsed (): number | null {
    const used = this.$store.state.printer.printer.print_stats?.filament_used as unknown
    return typeof used === 'number' && Number.isFinite(used) ? used : null
  }

  @Watch('filamentUsed', { immediate: true })
  onFilamentUsed (used: number | null) {
    this.sync().setUsed(used)
    this.viewer?.wake()
  }

  /** A new print clears what the last one left on the plate; a resume doesn't. */
  @Watch('printState')
  onPrintState (now: string, before: string) {
    if (now === 'printing' && before !== 'paused') {
      this.sync().trace.clear()
      this.sync().newPrint()
    }
    this.drawPrint()
  }

  // -- the screen, the strips and the plate's touches -------------------------

  get screen (): ScreenState {
    const printer = this.$store.state.printer.printer
    const phase = this.meshRun?.progress.phase
    const remembered = updateWatch.remembered
    const screen = screenFrom({
      printState: this.printState,
      updating: bannerVisible(remembered, updateWatch.now, !!updateWatch.answered),
      homing: this.hasWait([Waits.onHomeAll, Waits.onHomeXY, Waits.onHomeX, Waits.onHomeY, Waits.onHomeZ]) || phase === 'homing',
      probing: this.measuring || phase === 'measuring',
      // As the panel takes it, so that both say the same: what the file's own lines report.
      progress: (printer.display_status?.progress as number | undefined) ?? (this.$store.getters['printer/getPrintProgress'] as number),
      ...this.heaterReadings,
      filename: (printer.print_stats?.filename as string | undefined) ?? '',
      phase: printer['gcode_macro _PRINT_START_MARK']?.phase as string | undefined,
      printed: printer.print_stats?.print_duration as number | undefined,
      reckoned: printer.current_file?.estimated_time as number | undefined,
      layer: this.$store.getters['printer/getPrintLayer'] as number | null,
      layers: this.$store.getters['printer/getPrintLayers'] as number | null,
      colour: `#${this.partColour.toString(16).padStart(6, '0')}`,
      // A printer that hasn't reported yet, or whose firmware has stopped, isn't "Ready", nor at 0°: its screen is empty.
      connected: !!this.$store.state.socket.open && (bannerVisible(remembered, updateWatch.now, !!updateWatch.answered) || (this.$store.state.socket.acceptingNotifications === true && this.klippyReady))
    })
    const status = screen.status
    if (screen.connected && (status === 'heating' || status === 'cooling' || status === 'unknown')) screen.heatLabel = heaterWord(this, status)
    return screen
  }

  @Watch('screen')
  onScreen (screen: ScreenState) {
    this.viewer?.setScreen(screen)
  }

  /** The strips' pixels: Klipper's color_data for the M1's two neopixel chains. */
  get leds (): [LedStrip, LedStrip] {
    const printer = this.$store.state.printer.printer
    const strip = (name: string) => (printer[`neopixel ${name}`]?.color_data as number[][] | undefined) ?? null
    return [strip('Left'), strip('Right')]
  }

  @Watch('leds')
  onLeds () {
    this.viewer?.setLeds(...this.leds)
  }

  get dark (): boolean {
    return this.$vuetify.theme.dark
  }

  /** The stage takes the theme's colours. */
  @Watch('dark')
  async onDark () {
    await this.$nextTick()
    this.viewer?.restyle()
  }

  @Watch('shift')
  onShift (share: number) {
    this.viewer?.setShift(share)
  }

  @Watch('state')
  onState (state: ThumbState) {
    if (state === 'offline' && !this.shown) this.stop()
    else this.wake()
  }
}
</script>

<style lang="scss" scoped>
  .m1-live__slot {
    position: absolute;
    inset: 0;
  }

  /* The canvas is made in code (and kept between views), so it has no scope of its own. */
  .m1-live :deep(.m1-live__canvas) {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    transition: opacity 0.4s ease;
    cursor: grab;
    touch-action: pan-y;

    &:active {
      cursor: grabbing;
    }
  }

  /*
   * data-place='unknown' (not homed) marks the canvas but never dims it (KAN-5982: the whole stage went grey, and
   * flipped between grey and clear as each axis homed, which read as a white flash, KAN-5983). The head and bed
   * simply hold where they were last drawn; "not homed" is said in words (M1Parts' toolhead line, the position tile).
   */

  /* Where the stage's "Live" stands otherwise, and unlike it: a dark label with a dashed edge, on a pale picture. */
  .m1-live__old {
    position: absolute;
    top: 14px;
    left: 14px;
    padding: 4px 10px;
    border: 1px dashed rgb(255 255 255 / 70%);
    border-radius: 999px;
    background: #1c1c1e;
    color: #fff;
    font-size: 12px;
    font-weight: 600;
  }

  /* For a screen reader only: what has changed on the machine, in words. */
  .m1-live__said {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .m1-live--on {
    :deep(.m1-live__canvas) {
      opacity: 1;
    }

    /* It stays under the live one until that is all there: both half there would let the ground through. */
    :deep(.stage-still__m1) {
      opacity: 0;
      transition: opacity 0s linear 0.4s;
    }
  }
  .m1-live--still {
    :deep(.m1-live__canvas),
    :deep(.stage-still__m1) {
      transition: none;
    }
  }
</style>
