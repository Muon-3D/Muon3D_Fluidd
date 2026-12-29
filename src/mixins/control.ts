import { Component, Mixins, Watch } from 'vue-property-decorator'
import TypedCommandsMixin from './typed-commands'
import { cloudState } from '@/services/muon-cloud/state'
import ToolheadMixin from './toolhead'
import type { TemperaturePreset } from '@/store/config/types'
import type { Fan, Heater, Led, OutputPin, Sensor } from '@/store/printer/types'
import {
  clampTo,
  fanCommand,
  fanPercent,
  fileFilament,
  filamentSensed,
  lightsOutput,
  loadedChoice,
  materialChoices,
  materialInUse,
  materialsFrom,
  pinCommand,
  pinPercent,
  normaliseColour,
  saveMaterialColourCommand,
  saveMaterialCommand,
  savedMaterialColour,
  savedMaterialName,
  type Material,
  hotendLimitReason,
  type MaterialChoice
} from '@/services/control/model'
import { muonSetFilamentCommand, readFilamentRecord } from '@/services/control/filament-record'
import { presetCommands } from '@/util/temperature-preset'
import { zAdjustCommand } from '@/services/control/z-adjust'
import { tellHeadOrder, type Place3 } from '@/services/control/head-orders'
import { endOwnMotion, handMovePending, handMoveSettling, headStatus, settleMs, lockHandMove, noteOwnMotion, ownMotionActive, releaseHandMove, scriptsInFlight, meshSpan, planMove, noGoFromSettings, type MovePlan, type NoGoConfig, type Place } from '@/services/control/safe-move'
import { clearPendingLoadedColour, pendingLoadedColour, setPendingLoadedColour } from '@/services/control/loaded-colour'
import Vue from 'vue'
import { clearHeld, handState, holdPress, isHeld, noteSent, sentCount } from '@/services/control/hand-queue'
import { CHANGED, explain, IN_FLIGHT, runMovement } from '@/services/control/movement'
import { pressFor, type Expired } from '@/services/control/press'
import { partsReady, pressExpired } from '@/services/setup-anim/readiness'
import type { PartsAction } from '@/services/setup-anim/parts'
import { EventBus } from '@/eventBus'
import type { LoadedFilament } from '@/services/jobs/model'
import { fastPercent, materialMaxFlow, peakFlow, speedChoices, type SpeedChoice } from '@/services/control/speed'
import type { Move } from '@/store/gcodePreview/types'

/**
 * Ticks when a hand move starts and when its own-motion window ends
 * (safe-move's ownMotion), so `busy` is worked out again at both moments.
 */
const motionClock = Vue.observable({ epoch: 0 })

/** The control panels on the page now: a press held by one that is taken off the page (a view changes under it) is made by another. */
interface LivePanel { panelTarget: string, isGone: () => boolean }
const livePanels = new Set<LivePanel>()
let motionTimer: ReturnType<typeof setTimeout> | null = null

/** A print's peak flow, worked out once per parsed file, however many panels ask. */
const peakFlows = new WeakMap<readonly Move[], number | null>()

type Axis = 'X' | 'Y' | 'Z'

interface HandPress {
  expired?: Expired
  current?: () => boolean
  sent?: () => void
  refused?: (reason: string) => void
}

export type LimitKey = 'VELOCITY' | 'ACCEL' | 'SQUARE_CORNER_VELOCITY' | 'MINIMUM_CRUISE_RATIO' | 'ACCEL_TO_DECEL'

const limitSetting: Record<LimitKey, string> = {
  VELOCITY: 'max_velocity',
  ACCEL: 'max_accel',
  SQUARE_CORNER_VELOCITY: 'square_corner_velocity',
  MINIMUM_CRUISE_RATIO: 'minimum_cruise_ratio',
  ACCEL_TO_DECEL: 'max_accel_to_decel'
}

/** The heat below which a nozzle's − goes to Off and its + starts. */
export const NOZZLE_FLOOR = 170
export const BED_FLOOR = 40

/**
 * What Control's panels share: the printer's position, heaters, fans and
 * lights, as values, and the commands that change them. Each command is
 * the G-code Fluidd's own cards send, so Control and the cards agree.
 */
@Component
export default class ControlMixin extends Mixins(TypedCommandsMixin, ToolheadMixin) {
  get controlReady (): boolean {
    return this.commandControlAvailable && this.klippyReady && this.klippyConnected
  }

  readonly pressFor = pressFor

  adjustZ (by: number, expired = pressExpired(), checkPlace = () => '') {
    const command = zAdjustCommand(by, true)
    if (!command) return
    const refusal = () => this.controlLock || (!this.isHomed('Z') ? 'Home Z first.' : '') ||
      (this.hasWait(this.$waits.onZAdjust) ? IN_FLIGHT : '')
    const why = refusal()
    if (why) return this.refuseMove(why)
    const send = () => this.sendGcode(command, this.$waits.onZAdjust)
    // Layer tuning during a print is already running under the printer's
    // control. Only an idle adjustment starts a new hand move.
    if (this.printLocked) return send()
    runMovement(this, 'home_z', send, {
      label: 'app.fitted.move', expired, refusal: () => refusal() || (by < 0 ? this.handMoveWait() : '') || checkPlace()
    })
  }

  get panelTarget (): string {
    return `${this.commandTarget}|${cloudState.account?.id ?? ''}`
  }

  get controlLock (): string {
    if (!this.commandControlAvailable) return this.noControlReason
    return this.controlReady ? '' : this.notReadyReason
  }

  /** Printing or paused: moves, extrusion and motors are left alone. */
  /** Why the controls are locked when Klipper isn't ready: the connection, when that is what's gone. */
  get notReadyReason (): string {
    return this.socketConnected ? 'Klipper is not ready' : 'Not connected to the printer'
  }

  /**
   * Whether this is a Muon printer (an M1), from the gate primitive
   * `server/isMuonPrinter` (#296): true, false, or null until server.info
   * has answered. Named apart from MuonGatesMixin's isMuonPrinter so the
   * two mixins can sit together.
   */
  get muonPrinter (): boolean | null {
    const v = this.$store.getters['server/isMuonPrinter'] as boolean | null | undefined
    return v === undefined ? null : v
  }

  /**
   * A real print is running or paused, by print_stats (Klipper's own record
   * of a print), not by idle_timeout, which reads Printing for ANY G-code,
   * a jog included (KAN-2120). Only this says "printing" to the person.
   */
  get printLocked (): boolean {
    const state = String(this.$store.state.printer.printer.print_stats?.state ?? '').toLowerCase()
    return state === 'printing' || state === 'paused' || this.printerPrinting || this.printerPaused
  }

  /**
   * The printer is busy with this page's own hand move (a jog, the trackpad,
   * Go to) and nothing else: KAN-2120. Moving stays open then, so a new
   * target is planned from the commanded end position and queued behind it.
   */
  get busyWithOwnMove (): boolean {
    // Read so this is worked out again when the move's window ends (the window itself isn't reactive).
    const seen = motionClock.epoch >= 0
    const commanded = this.$store.state.printer.printer.gcode_move?.gcode_position as number[] | undefined
    return seen && !this.printLocked && this.printerState === 'busy' && ownMotionActive(this.panelTarget, Date.now(), commanded)
  }

  /**
   * Moves, extrusion and motors are left alone: a real print, or the printer
   * busy with something that isn't this page's own hand move (homing, a
   * macro, another client). See printLocked and busyWithOwnMove.
   */
  get busy (): boolean {
    return this.printLocked || (this.printerState === 'busy' && !this.busyWithOwnMove)
  }

  /** The printer stopped being busy: the own-move window ends, so the next busy (a macro from anywhere) locks moving. */
  @Watch('printerState')
  onPrinterStateForOwnMove (now: string, before: string) {
    if (before === 'busy' && now !== 'busy') {
      endOwnMotion()
      motionClock.epoch++
    }
  }

  /** Why moving is locked, in words: "printing" only for a real print. '' when it isn't. */
  get moveLockReason (): string {
    if (this.printLocked) return 'Not while printing.'
    if (this.busy) return 'The printer is busy. Moving comes back when it finishes.'
    return ''
  }

  /**
   * A hand move is in flight: its script hasn't returned, or the head hasn't
   * been reported where it was sent, or the printer is busy with it. Nothing
   * is refused for it: the keys show they are busy, and a press is held and
   * sent once the printer is ready (holdMove). Klipper decides what is safe.
   */
  get moveInFlight (): boolean {
    // Read so this is worked out again when a move starts and when its wait ends (neither is reactive by itself).
    const seen = motionClock.epoch >= 0
    if (!seen || this.printLocked) return false
    const commanded = this.$store.state.printer.printer.gcode_move?.gcode_position as number[] | undefined
    return scriptsInFlight.count > 0 || this.busyWithOwnMove || handMovePending(commanded, this.panelTarget)
  }

  /** A press is waiting for the printer, to go when it is ready. */
  get moveHeld (): boolean {
    return handState.held
  }

  /** Klipper's reason for turning a move down, or that a held press ran out of time ('' when there is nothing to say). */
  get moveNotice (): string {
    return handState.notice
  }

  created () {
    livePanels.add(this)
  }

  beforeDestroy () {
    livePanels.delete(this)
  }

  /** This component has been taken off the page: a press it held is no longer its to send. */
  isGone (): boolean {
    return (this as unknown as { _isDestroyed?: boolean })._isDestroyed === true
  }

  /**
   * Hold a press that came too early (the last move is still in flight): the
   * latest press replaces the one waiting, and it is made again, with every
   * check, the moment the printer is ready. After a few seconds it is dropped,
   * and the page says so. `run` is the whole press.
   */
  holdMove (run: (panel: ControlMixin) => unknown, ready: () => boolean, expired: Expired) {
    const target = this.panelTarget
    holdPress(target, () => {
      // The panel that held it may have gone (a view changed under it): another on the same printer makes the press.
      const panel = (this.isGone() ? [...livePanels].find(p => !p.isGone() && p.panelTarget === target) : this) as ControlMixin | undefined
      if (!panel) {
        handState.notice = 'That press was not sent: the view it was made in is gone. Press it again.'
        handState.noticeKind = 'dropped'
        return
      }
      // A print began, or this is another printer now: the press is moot (Klipper's state decides, the page just doesn't send).
      if (target !== panel.panelTarget || panel.printLocked) return panel.refuseMove(panel.moveLockReason || CHANGED)
      const before = sentCount.n
      run(panel)
      // Taken, then not sent because the printer is now busy with something that isn't this page's move: say so.
      if (sentCount.n === before && !isHeld() && panel.busy && !panel.printLocked) {
        handState.notice = 'That press was not sent: the printer is busy with something else.'
        handState.noticeKind = 'dropped'
      }
    }, () => this.isGone() || ready(), expired)
  }

  get toolhead () {
    return this.$store.state.printer.printer.toolhead ?? {}
  }

  get position (): number[] {
    return (this.toolhead.position as number[] | undefined) ?? [0, 0, 0, 0]
  }

  get axisMin (): number[] {
    return (this.toolhead.axis_minimum as number[] | undefined) ?? [0, 0, 0]
  }

  get axisMax (): number[] {
    return (this.toolhead.axis_maximum as number[] | undefined) ?? [200, 200, 200]
  }

  get homedAxes (): string {
    return ((this.toolhead.homed_axes as string | undefined) ?? '').toUpperCase()
  }

  get xySpeed (): number {
    return this.$store.state.config.uiSettings.general.defaultToolheadXYSpeed as number
  }

  get zSpeed (): number {
    return this.$store.state.config.uiSettings.general.defaultToolheadZSpeed as number
  }

  // -- heat ------------------------------------------------------------------

  get heaters (): Heater[] {
    return (this.$store.getters['printer/getHeaters'] as Heater[]) ?? []
  }

  get nozzle (): Heater | null {
    return this.heaters.find(h => h.name === 'extruder') ?? null
  }

  get bed (): Heater | null {
    return this.heaters.find(h => h.name === 'heater_bed') ?? null
  }

  get chamber (): Sensor | null {
    const sensors = (this.$store.getters['printer/getSensors'] as Sensor[]) ?? []
    return sensors.find(s => /chamber/i.test(s.name)) ?? null
  }

  get presets (): TemperaturePreset[] {
    return (this.$store.getters['config/getTempPresets'] as TemperaturePreset[]) ?? []
  }

  get materials (): Material[] {
    return materialsFrom(this.presets)
  }

  get material (): Material | null {
    return materialInUse(this.materials, this.nozzle?.target ?? 0, this.bed?.target ?? 0)
  }

  get materialChoices (): MaterialChoice[] {
    return materialChoices(this.materials)
  }

  /** Whether the printer can remember the material itself (Klipper's [save_variables]; the M1 has it). */
  get savesMaterial (): boolean {
    const printer = this.$store?.state?.printer?.printer
    return !!printer && typeof printer === 'object' && 'save_variables' in printer
  }

  get loadedMaterial (): MaterialChoice | null {
    const name = savedMaterialName(this.$store?.state?.printer?.printer?.save_variables?.variables)
    const choice = loadedChoice(this.materialChoices, name)
    const colour = this.loadedColour
    return choice && colour ? { ...choice, colour } : choice
  }

  /**
   * Whether filament is in the printer, from a trustworthy filament sensor
   * (a switch sensor, switched on; see filamentSensed): null when none
   * reports, where only what someone said is loaded can tell.
   */
  get filamentSensed (): boolean | null {
    return filamentSensed(this.$store.state.printer.printer)
  }

  /**
   * Whether the printer has a material loaded, and which: the filament sensor
   * says whether there is any, the recorded material says which. With no
   * sensor reporting, a recorded material is what there is to go on. A
   * material chosen as a preset (the heater targets) says nothing about this.
   */
  get loadedFilament (): LoadedFilament {
    const name = this.loadedMaterial?.name ?? null
    const sensed = this.filamentSensed
    return { loaded: sensed ?? !!name, name }
  }

  /**
   * While a print runs and nobody has said what's loaded: what its file was
   * sliced for, which is what is feeding now. Shown as that, never saved as
   * the loaded record (14 Oct: Walnut printing showed "Not set").
   */
  get printingWith (): { name: string, colour: string | null } | null {
    if (this.loadedMaterial || !(this.printerPrinting || this.printerPaused)) return null
    return fileFilament(this.$store.state.printer.printer.current_file)
  }

  get confirmedLoadedColour (): string | null {
    return savedMaterialColour(this.$store?.state?.printer?.printer?.save_variables?.variables)
  }

  get loadedColour (): string | null {
    const confirmed = this.confirmedLoadedColour
    const printer = this.$store?.state?.printer?.printer
    if (
      this.savesMaterial &&
      printer &&
      pendingLoadedColour.colour &&
      pendingLoadedColour.printer === printer &&
      pendingLoadedColour.target === this.panelTarget
    ) {
      if (confirmed === pendingLoadedColour.baseline) {
        return pendingLoadedColour.colour
      }
      clearPendingLoadedColour()
    }
    return confirmed
  }

  /**
   * The printer keeps ONE filament record (muon_filament, KAN-9485). On such a printer the material and colour are set by
   * MUON_SET_FILAMENT, the printer's own single writer, and never by SAVE_VARIABLE (Jack, option b). The one switch for both
   * the picker and the slicer's material drawer; printers without the record keep the old SAVE_VARIABLE writes.
   */
  get hasFilamentRecord (): boolean {
    return readFilamentRecord(this.$store?.state?.printer?.printer?.save_variables?.variables) !== null
  }

  /**
   * Sets the loaded filament through MUON_SET_FILAMENT: what is not given stays as the printer has it. Nothing is sent, and
   * the person is told, when the material is unknown or any argument fails the allowlist's checks. True if it was sent.
   */
  setFilament (change: { material?: string, colour?: string | null }, source: 'user' | 'file' = 'user'): boolean {
    const record = readFilamentRecord(this.$store?.state?.printer?.printer?.save_variables?.variables)
    const material = change.material ?? this.loadedMaterial?.name ?? (record?.loaded ? record.material : null)
    if (!material) {
      if (source === 'user') EventBus.$emit('Pick a material first.', { type: 'error', timeout: 6000 })
      return false
    }
    const colour = change.colour !== undefined ? change.colour : this.loadedColour
    const command = muonSetFilamentCommand({ material, colour, source })
    if (!command) {
      if (source === 'user') EventBus.$emit('That material or colour cannot be set: use up to 16 letters, digits, _ + . - and a six-digit colour.', { type: 'error', timeout: 8000 })
      return false
    }
    this.sendGcode(command)
    return true
  }

  setLoadedMaterial (choice: MaterialChoice) {
    if (this.hasFilamentRecord) {
      this.setFilament({ material: choice.name })
      return
    }
    if (this.savesMaterial) {
      this.sendGcode(saveMaterialCommand(choice.name))
    }
  }

  setLoadedColour (colour: string) {
    const hex = normaliseColour(colour)
    if (!hex) return
    if (this.savesMaterial) {
      const confirmed = this.confirmedLoadedColour
      const printer = this.$store?.state?.printer?.printer
      if (!printer || hex === confirmed) {
        clearPendingLoadedColour()
      } else {
        setPendingLoadedColour(printer, this.panelTarget, hex, confirmed)
      }
      if (this.hasFilamentRecord) {
        if (!this.setFilament({ colour: hex })) clearPendingLoadedColour()
      } else {
        this.sendGcode(saveMaterialColourCommand(hex))
      }
    }
  }

  /** The extruder's hard limit, from printer.cfg, or null when the printer didn't say. */
  get extruderMaxTemp (): number | null {
    const max = Number(this.$store.state.printer?.printer?.configfile?.settings?.extruder?.max_temp)
    return Number.isFinite(max) && max > 0 ? max : null
  }

  /** Tells the person why nothing was sent, when the material is hotter than the hotend can go. True if it is. */
  refuseTooHot (name: string | undefined, nozzle: number | null | undefined): boolean {
    const reason = hotendLimitReason(name, nozzle, this.extruderMaxTemp)
    if (!reason) return false
    EventBus.$emit(reason, { type: 'error', timeout: 8000 })
    return true
  }

  /** Heats for a material: as its preset says when it has one, else to its temperatures. */
  heatFor (choice: MaterialChoice) {
    if (!this.controlReady) return
    if (this.refuseTooHot(choice.name, choice.nozzle)) return
    const preset = choice.presetId === null ? undefined : this.presets.find(p => p.id === choice.presetId)
    if (preset) {
      presetCommands(preset).forEach(g => this.sendGcode(g))
      return
    }
    if (choice.nozzle !== null) this.setHeater(this.nozzle, choice.nozzle)
    if (choice.bed !== null) this.setHeater(this.bed, choice.bed)
  }

  setHeater (heater: Heater | null, target: number) {
    const current = this.heaters.find(h => h.name === heater?.name)
    if (!this.controlReady || !current || !Number.isFinite(target) || target < 0 || target > (current.maxTemp ?? 300)) return
    this.sendGcode(`SET_HEATER_TEMPERATURE HEATER=${current.name} TARGET=${Math.round(target)}`)
  }

  applyMaterial (material: Material) {
    if (!this.controlReady) return
    if (this.refuseTooHot(material.name, material.nozzle)) return
    const preset = this.presets.find(p => p.id === material.id)
    if (preset) presetCommands(preset).forEach(g => this.sendGcode(g))
  }

  async coolDown () {
    if (!this.controlReady) return
    const target = this.panelTarget
    if (this.busy) {
      const ok = await this.$confirm('The printer is busy. With the heaters off, what it is doing now will most likely fail.', {
        title: 'Turn the heaters off?',
        buttonTrueText: 'Turn them off',
        buttonFalseText: 'Leave them on',
        danger: true
      })
      if (!ok) return
    }
    if (this.controlReady && target === this.panelTarget) this.sendGcode('TURN_OFF_HEATERS')
  }

  // -- move ------------------------------------------------------------------

  isHomed (axes: string): boolean {
    return axes.toUpperCase().split('').every(a => this.homedAxes.includes(a))
  }

  /**
   * On a Muon printer (or one not known yet) a Z saved reversed moves the
   * normal way: reversing the M1's plate only crashed it. Another printer may
   * need any axis reversed.
   */
  inverted (axis: Axis): boolean {
    if (axis.toLowerCase() === 'z' && this.$store.getters['server/isMuonPrinter'] !== false) return false
    return !!this.$store.state.config.uiSettings.general.axis?.[axis.toLowerCase()]?.inverted
  }

  /**
   * The no-go regions this printer declares in [bed_mesh], read live. Until
   * the printer's config has loaded at all, the regions are unknown: treated
   * as unreadable, so only raising the head is allowed.
   */
  get noGo (): NoGoConfig | null | 'invalid' {
    return noGoFromSettings(this.$store.state.printer.printer.configfile?.settings)
  }

  /**
   * Toolhead minus G-code position, per axis: the mesh and G-code offsets now
   * in force. Planning is done in toolhead (real) coordinates; a move is sent
   * in G-code coordinates, so a planned place is sent minus this. Null when
   * the G-code position isn't known.
   */
  get gcodeOffset (): [number, number, number] | null {
    const gcode = this.$store.state.printer.printer.gcode_move?.gcode_position as number[] | undefined
    if (!Array.isArray(gcode)) return null
    const d = [0, 1, 2].map(i => Number(this.position[i]) - Number(gcode[i]))
    return d.every(Number.isFinite) ? d as [number, number, number] : null
  }

  /**
   * Why a hand move must wait, or '' if it can go: the head position isn't
   * this connection's yet, a G-code script is still running (a move sent now
   * would run from wherever it leaves the head), or the last hand move hasn't
   * been reported. Read fresh, never cached.
   *
   * On every printer, not only one with no-go regions (KAN-1745): a jog is a
   * relative move, and one planned from a position that lags can be refused
   * by Klipper ("Move out of range"), which aborts the script before its
   * RESTORE_GCODE_STATE and leaves the printer in G91 for the console and
   * macros after it. Waiting for the last move to land keeps every jog inside
   * the limits it was clamped to.
   */
  handMoveWait (): string {
    if (!headStatus.fresh) return 'Wait for the printer to report where the head is.'
    if (scriptsInFlight.count > 0) return 'Wait for the printer to finish what it is doing.'
    if (handMoveSettling(this.$store.state.printer.printer.gcode_move?.gcode_position, this.panelTarget)) return 'Wait for the head to finish moving.'
    return ''
  }

  /** Losing control (disconnect, Klippy not ready, sign-out) ends any wait: the next move plans afresh. */
  @Watch('controlReady')
  onControlReadyForHandMove (ready: boolean) {
    if (!ready) {
      releaseHandMove()
      clearHeld()
      // Klippy gone (restart, shutdown, disconnect): it is subscribed afresh
      // when it comes back, so wait for that status before planning. (Losing
      // control for other reasons keeps the same subscription.)
      if (!this.klippyReady || !this.klippyConnected) headStatus.fresh = false
    }
  }

  /**
   * Plan a move to `realTo` (toolhead coordinates) against the bed's no-go
   * regions. Steps come back in G-code coordinates, ready to send.
   */
  planHandMove (realTo: [number, number, number]): MovePlan {
    const noGo = this.noGo
    const limits = { min: this.axisMin.slice(0, 3) as [number, number, number], max: this.axisMax.slice(0, 3) as [number, number, number] }
    const from = { x: Number(this.position[0]), y: Number(this.position[1]), z: Number(this.position[2]) }
    const to = { x: realTo[0], y: realTo[1], z: realTo[2] }
    if (noGo === null) return planMove(from, to, null, limits)
    const offset = this.gcodeOffset
    if (!offset) return { ok: false, reason: 'The head position is not known.' }
    const plan = planMove(from, to, noGo, limits, meshSpan(this.$store.state.printer.printer.bed_mesh), this.isHomed('Z'), this.isHomed('XY'))
    if (!plan.ok) return plan
    const toGcode = (p: Place): Place => {
      const out: Place = {}
      ;(['X', 'Y', 'Z'] as Axis[]).forEach((a, i) => { if (p[a] !== undefined) out[a] = Math.round((p[a] as number - offset[i]) * 1000) / 1000 })
      return out
    }
    return { ...plan, steps: plan.steps.map(toGcode) }
  }

  refuseMove (reason: string) {
    EventBus.$emit(reason, { type: 'warning' })
  }

  /** For the 3D view: where this move takes the head, by which way, and how fast. */
  tellHeadWay (realTo: number[], steps: Place[] | null) {
    tellHeadOrder(() => {
      const here = [0, 1, 2].map(i => Number(this.position[i]))
      const offset = this.gcodeOffset ?? [0, 0, 0]
      let at = here
      const places = steps?.map(p => (at = (['X', 'Y', 'Z'] as Axis[]).map((a, i) => p[a] !== undefined ? (p[a] as number) + offset[i] : at[i]))) ?? [realTo.slice(0, 3)]
      const way = places.map((to, i) => ({ to: to as Place3, speed: to[2] !== (places[i - 1] ?? here)[2] ? this.zSpeed : this.xySpeed }))
      return way.every(({ to, speed }) => speed > 0 && to.every(Number.isFinite)) ? way : null
    })
  }

  /** Make the next hand move wait for this one to land (on every printer: see handMoveWait). */
  markHandMove (realTo: number[], steps: Place[] | null = null) {
    this.tellHeadWay(realTo, steps)
    const offset = this.gcodeOffset
    if (!offset) return
    const now = Date.now()
    const travel = this.travelMs(realTo)
    const target = realTo.slice(0, 3).map((v, i) => Math.round((v - offset[i]) * 1000) / 1000)
    lockHandMove(target, this.panelTarget, now, travel)
    noteSent()
    // Only a move sent while the printer wasn't busy opens the own-move window; one sent mid-move never extends it
    // (it only moves the window's target, so the printer heading there still counts as this page's move).
    const from = (this.$store.state.printer.printer.gcode_move?.gcode_position as number[] | undefined)?.slice(0, 3)
    const ms = noteOwnMotion(this.panelTarget, now, travel, this.printerState !== 'busy', target, from)
    motionClock.epoch++
    // Wake once the own-move window and the wait for the head to land have both run out, so "in flight" reads again then.
    if (motionTimer !== null) clearTimeout(motionTimer)
    motionTimer = setTimeout(() => { motionTimer = null; motionClock.epoch++ }, Math.max(ms, settleMs(travel)) + 20)
  }

  /**
   * About how long a hand move to `realTo` takes, ms: across at the head's
   * speed, up and down at the plate's, counting a lift to the notch's
   * traverse height and back when the plan lifts.
   */
  travelMs (realTo: number[]): number {
    const p = [0, 1, 2].map(i => Number(this.position[i]))
    const xy = Math.hypot(realTo[0] - p[0], realTo[1] - p[1])
    let z = Math.abs(realTo[2] - p[2])
    const noGo = this.noGo
    if (noGo && noGo !== 'invalid') {
      const plan = this.planHandMove([realTo[0], realTo[1], realTo[2]])
      if (plan.ok && plan.lifted) {
        const over = Number(plan.steps[0].Z) + (this.gcodeOffset ?? [0, 0, 0])[2]
        z = Math.abs(over - p[2]) + Math.abs(over - realTo[2])
      }
    }
    const ms = (xy / this.xySpeed + z / this.zSpeed) * 1000
    return Number.isFinite(ms) ? ms : 0
  }

  /** A hand move or home from a control: its request is flagged, so Klipper's refusal shows beside the controls (KAN-2606). Anything else keeps its toast. */
  sendHandGcode (gcode: string, wait?: string) {
    this.sendGcode(gcode, wait, true)
  }

  sendHandMove (movementGcode: string, rate: number, absolute = false) {
    this.sendHandGcode(this.moveScript(movementGcode, rate, absolute))
  }

  /** Send a planned move: lift, across, down, as one absolute script. */
  sendPlannedMoves (steps: Place[]) {
    const line = (p: Place) => {
      const words = (['X', 'Y', 'Z'] as Axis[]).filter(a => p[a] !== undefined).map(a => `${a}${p[a]}`)
      const rate = p.Z !== undefined ? this.zSpeed : this.xySpeed
      return `G1 ${words.join(' ')} F${rate * 60}`
    }
    this.sendHandGcode(['SAVE_GCODE_STATE NAME=_ui_movement', 'G90', ...steps.map(line), 'RESTORE_GCODE_STATE NAME=_ui_movement'].join('\n'))
  }

  /**
   * A new press may wait behind the previous hand move. A confirmed move
   * never queues again. Check the axes and plan from the current position
   * only after the read, even if the person spent time fitting parts.
   */
  handStep (action: PartsAction, axes: string, press: HandPress, retry: (panel: ControlMixin, expired: Expired) => void, send: () => boolean): boolean | 'held' | Promise<boolean> {
    const expired = press.expired ?? pressExpired()
    const wait = () => axes ? this.handMoveWait() : this.homeMustWait() ? IN_FLIGHT : ''
    const why = () => {
      if (press.current?.() === false) return CHANGED
      if (this.controlLock || this.moveLockReason) return this.controlLock || this.moveLockReason
      if (axes && !this.isHomed(axes)) return 'Home ' + axes + ' first.'
      if (axes && ![this.xySpeed, this.zSpeed].every(v => Number.isFinite(v) && v > 0)) return 'Set the jog speeds in Settings first.'
      return ''
    }
    const refuse = (reason: string) => {
      press.refused?.(reason)
      return explain(this, reason)
    }
    const reason = why()
    if (reason) return refuse(reason)
    if (wait() && partsReady(this.$store.state.printer.printer, action)) {
      this.holdMove(panel => retry(panel, expired), () => !wait(), expired)
      return 'held'
    }
    return runMovement(this, action, () => {
      if (!send()) return false
      press.sent?.()
      return true
    }, {
      label: axes ? 'app.fitted.move' : '',
      expired,
      own: () => this.busyWithOwnMove,
      refusal: () => why() || wait(),
      refuse
    })
  }

  /** A step along one axis, cut short at the machine's limits, kept out of the bed's no-go regions. */
  moveBy (axis: Axis, distance: number, expired = pressExpired()) {
    if (!Number.isFinite(distance)) return this.refuseMove('Enter a distance to move.')
    return this.handStep(axis === 'Z' ? 'home' : 'home_xy', axis, { expired },
      p => p.moveBy(axis, distance, expired), () => this.stepAxis(axis, distance))
  }

  stepAxis (axis: Axis, distance: number): boolean {
    const i = 'XYZ'.indexOf(axis)
    const signed = this.inverted(axis) ? -distance : distance
    const target = clampTo(this.position[i] + signed, this.axisMin[i], this.axisMax[i])
    const by = Math.round((target - this.position[i]) * 1000) / 1000
    if (!by) return explain(this, 'The head is already at that limit.')
    const realTo = [0, 1, 2].map(j => Number(this.position[j])) as [number, number, number]
    realTo[i] = target
    const plan = this.planHandMove(realTo)
    if (!plan.ok) return explain(this, plan.reason)
    if (plan.lifted) this.sendPlannedMoves(plan.steps)
    else this.sendHandMove(`${axis}${by}`, axis === 'Z' ? this.zSpeed : this.xySpeed)
    this.markHandMove(realTo, plan.lifted ? plan.steps : null)
    return true
  }

  /**
   * A diagonal step: X and Y at once, cut short at the machine's limits.
   * Sent through moveTo, so it gets the same checks as every hand move
   * (homed, not printing, the hand-move wait and the no-go planner).
   */
  moveByXY (dx: number, dy: number, expired = pressExpired()): boolean | 'held' | Promise<boolean> {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return explain(this, 'Enter a distance to move.')
    return this.handStep('home_xy', 'XY', { expired },
      p => p.moveByXY(dx, dy, expired), () => this.stepXY(dx, dy))
  }

  stepXY (dx: number, dy: number): boolean {
    // Planned from the toolhead (commanded) position and sent as a relative
    // step, as moveBy does, so a position that lags can't swallow a step.
    const realTo = [0, 1, 2].map(j => Number(this.position[j])) as [number, number, number]
    const by: number[] = [0, 0]
    ;(['X', 'Y'] as Axis[]).forEach((axis, i) => {
      const d = axis === 'X' ? dx : dy
      const signed = this.inverted(axis) ? -d : d
      const target = clampTo(this.position[i] + signed, this.axisMin[i], this.axisMax[i])
      by[i] = Math.round((target - this.position[i]) * 1000) / 1000
      realTo[i] = target
    })
    if (!by[0] && !by[1]) return explain(this, 'The head is already at that limit.')
    const plan = this.planHandMove(realTo)
    if (!plan.ok) { this.refuseMove(plan.reason); return false }
    if (plan.lifted) this.sendPlannedMoves(plan.steps)
    else this.sendHandMove(['X', 'Y'].filter((_, i) => by[i]).map(a => `${a}${by['XY'.indexOf(a)]}`).join(' '), this.xySpeed)
    this.markHandMove(realTo, plan.lifted ? plan.steps : null)
    return true
  }

  /**
   * Why a move to a place in G-code coordinates would be refused now, or ''
   * when moveTo would send it: the same gates and the same plan as moveTo,
   * in words, not counting the hand-move wait. A live drag stops on it.
   */
  moveRefusal (place: { X?: number, Y?: number, Z?: number }): string {
    if (!this.controlReady) return this.controlLock || 'Not connected to the printer'
    if (this.printLocked) return 'Not while printing: moving the head would ruin the print.'
    if (this.busy) return 'Wait for the printer to finish what it is doing.'
    if (![this.xySpeed, this.zSpeed].every(v => Number.isFinite(v) && v > 0)) return 'Set the jog speeds in Settings first.'
    const axes = (['X', 'Y', 'Z'] as Axis[]).filter(a => place[a] !== undefined)
    if (!axes.length) return 'Nothing to move.'
    for (const axis of axes) {
      const i = 'XYZ'.indexOf(axis)
      const value = place[axis] as number
      if (!this.isHomed(axis)) return `Home ${axis} first.`
      if (!Number.isFinite(value) || value < this.axisMin[i] || value > this.axisMax[i]) return 'That spot is outside the machine.'
    }
    const offset = this.gcodeOffset ?? [0, 0, 0]
    const realTo = (['X', 'Y', 'Z'] as Axis[]).map((a, i) => place[a] !== undefined ? (place[a] as number) + offset[i] : Number(this.position[i])) as [number, number, number]
    const plan = this.planHandMove(realTo)
    return plan.ok ? '' : plan.reason
  }

  /** To a place given in G-code coordinates, inside the machine and out of the bed's no-go regions. True when it was sent. */
  moveTo (place: Place, press: HandPress = {}): boolean | 'held' | Promise<boolean> {
    const target = { ...place }
    const axes = (['X', 'Y', 'Z'] as Axis[]).filter(axis => target[axis] !== undefined).join('')
    if (!axes) return explain(this, 'Nothing to move.')
    return this.handStep(target.Z === undefined ? 'home_xy' : 'home', axes, press,
      (p, expired) => p.moveTo(target, { ...press, expired }), () => this.goToPlace(target))
  }

  goToPlace (place: Place): boolean {
    const parts: string[] = []
    let rate = this.xySpeed
    for (const axis of ['X', 'Y', 'Z'] as Axis[]) {
      const value = place[axis]
      if (value === undefined) continue
      const i = 'XYZ'.indexOf(axis)
      if (!Number.isFinite(value) || value < this.axisMin[i] || value > this.axisMax[i]) return explain(this, 'That spot is outside the machine.')
      parts.push(`${axis}${value}`)
      if (axis === 'Z') rate = Math.min(rate, this.zSpeed)
    }
    const offset = this.gcodeOffset ?? [0, 0, 0]
    const realTo = (['X', 'Y', 'Z'] as Axis[]).map((a, i) => place[a] !== undefined ? (place[a] as number) + offset[i] : Number(this.position[i])) as [number, number, number]
    const plan = this.planHandMove(realTo)
    if (!plan.ok) { this.refuseMove(plan.reason); return false }
    if (plan.lifted) this.sendPlannedMoves(plan.steps)
    else this.sendHandMove(parts.join(' '), rate, true)
    this.markHandMove(realTo, plan.lifted ? plan.steps : null)
    return true
  }

  /** A script or hand move is still in flight, so Home waits behind it. */
  homeMustWait (): boolean {
    return scriptsInFlight.count > 0 || handMoveSettling(this.$store.state.printer.printer.gcode_move?.gcode_position, this.panelTarget)
  }

  homeWait (axes = ''): string {
    if (axes === 'XY') return this.$waits.onHomeXY
    if (axes === 'Z') return this.$waits.onHomeZ
    return this.$waits.onHomeAll
  }

  get xyPartsReady (): boolean {
    return partsReady(this.$store.state.printer.printer, 'home_xy')
  }

  home (axes = '', expired = pressExpired()) {
    const action = axes === 'Z' ? 'home_z' : axes === 'XY' ? 'home_xy' : 'home'
    return this.handStep(action, '', { expired }, p => p.home(axes, expired), () => {
      noteSent()
      this.sendHandGcode(axes ? `G28 ${axes.split('').join(' ')}` : 'G28', this.homeWait(axes))
      return true
    })
  }

  homing (axes = ''): boolean {
    return this.hasWait(this.homeWait(axes))
  }

  motorsOff () {
    if (!this.controlReady || this.busy) return
    this.sendGcode('M84')
  }

  // -- speed and tuning ------------------------------------------------------

  get gcodeMove () {
    return this.$store.state.printer.printer.gcode_move ?? {}
  }

  get speedFactor (): number {
    return Math.round(((this.gcodeMove.speed_factor as number | undefined) ?? 1) * 100)
  }

  get flowFactor (): number {
    return Math.round(((this.gcodeMove.extrude_factor as number | undefined) ?? 1) * 100)
  }

  setSpeed (percent: number) {
    if (!this.controlReady || !Number.isFinite(percent) || percent < 1 || percent > 500) return
    this.sendGcode(`M220 S${Math.round(percent)}`)
  }

  /** The moves of the file being printed, when the G-code preview holds it. */
  get printMoves (): readonly Move[] | null {
    const printing = (this.$store.state.printer.printer.print_stats?.filename as string | undefined) ?? ''
    const file = this.$store.getters['gcodePreview/getFile'] as { filename: string, path?: string } | undefined
    if (!printing || !file || this.$store.state.gcodePreview.parserWorker) return null
    const path = file.path ? `${file.path}/${file.filename}` : file.filename
    return path === printing ? this.$store.getters['gcodePreview/getMoves'] as Move[] : null
  }

  /**
   * Slow, Normal and Fast for the print running (services/control/speed.ts):
   * Fast is as much faster as the nozzle can melt this filament for this
   * print, or a quarter when the print's flow isn't known.
   */
  get speedChoices (): SpeedChoice[] {
    const moves = this.printMoves
    let peak: number | null = null
    if (moves) {
      if (!peakFlows.has(moves)) {
        const diameter = Number(this.$store.state.printer.printer.configfile?.settings?.extruder?.filament_diameter) || 1.75
        peakFlows.set(moves, peakFlow(moves, diameter))
      }
      peak = peakFlows.get(moves) ?? null
    }
    const metadata = this.$store.state.printer.printer.current_file as { filament_type?: string } | undefined
    const maxFlow = (this.$store.state.gcodePreview.maxFlow as number | null) ??
      materialMaxFlow(metadata?.filament_type) ??
      materialMaxFlow(this.loadedMaterial?.name)
    return speedChoices(fastPercent(peak, maxFlow), peak !== null && maxFlow !== null)
  }

  /** "Slow", "Normal", "Fast", or "110%" for anything else. */
  get speedLabel (): string {
    return this.speedChoices.find(c => c.percent === this.speedFactor)?.label ?? `${this.speedFactor}%`
  }

  setFlow (percent: number) {
    if (!this.controlReady || !Number.isFinite(percent) || percent < 1 || percent > 300) return
    this.sendGcode(`M221 S${Math.round(percent)}`)
  }

  get pressureAdvance (): number | null {
    return this.activeExtruder?.pressure_advance ?? null
  }

  setPressureAdvance (value: number) {
    if (!this.controlReady || !Number.isFinite(value) || value < 0 || value > 2) return
    this.sendGcode(`SET_PRESSURE_ADVANCE ADVANCE=${value}`)
  }

  /** Configured ceiling. Live status is a current value, never authority for a new limit. */
  limitMaximum (key: LimitKey): number | null {
    const setting = this.$store.state.printer.printer.configfile?.settings?.printer?.[limitSetting[key]]
    const parsed = typeof setting === 'number' || (typeof setting === 'string' && setting.trim() !== '')
      ? Number(setting)
      : Number.NaN
    if (!Number.isFinite(parsed) || parsed <= 0) return null
    return key === 'MINIMUM_CRUISE_RATIO' ? Math.min(parsed, 1) : parsed
  }

  /** Velocity, acceleration, square corner velocity and the cruise ratio, until a restart. */
  setLimit (key: LimitKey, value: number) {
    const maximum = this.limitMaximum(key)
    if (!this.controlReady || maximum === null || !Number.isFinite(value) || value < 0 || value > maximum || (['VELOCITY', 'ACCEL'].includes(key) && value <= 0)) return
    this.sendGcode(`SET_VELOCITY_LIMIT ${key}=${value}`)
  }

  // -- fans and lights -------------------------------------------------------

  get fans (): Fan[] {
    return (this.$store.getters['printer/getAllFans'] as Fan[]) ?? []
  }

  get partFan (): Fan | null {
    return this.fans.find(f => f.type === 'fan') ?? null
  }

  fanValue (fan: Fan): number {
    return fanPercent(fan)
  }

  setFan (fan: Fan, percent: number) {
    if (!this.controlReady || !Number.isFinite(percent) || percent < 0 || percent > 100) return
    const gcode = fanCommand(fan, percent)
    if (gcode) this.sendGcode(gcode)
  }

  get lightsPin (): OutputPin | null {
    return lightsOutput((this.$store.getters['printer/getPins'] as OutputPin[]) ?? [])
  }

  get lightsLed (): Led | null {
    return this.lightsPin ? null : lightsOutput((this.$store.getters['printer/getAllLeds'] as Led[]) ?? [])
  }

  get hasLights (): boolean {
    return !!this.lightsPin || !!this.lightsLed
  }

  /** The lights, 0 to 100. */
  get lightsValue (): number {
    if (this.lightsPin) return pinPercent(this.lightsPin.value)
    const data = this.lightsLed?.color_data?.[0] ?? []
    return Math.round(Math.max(0, ...data) * 100)
  }

  setLights (value: number | boolean) {
    if (!this.controlReady || (typeof value === 'number' && (!Number.isFinite(value) || value < 0 || value > 100))) return
    const percent = typeof value === 'boolean' ? (value ? 100 : 0) : value
    if (this.lightsPin) {
      this.sendGcode(pinCommand(this.lightsPin, this.lightsPin.pwm ? percent : percent > 0))
    } else if (this.lightsLed) {
      const v = Math.round(percent) / 100
      this.sendGcode(`SET_LED LED=${this.lightsLed.name} RED=${v} GREEN=${v} BLUE=${v} WHITE=${v}`)
    }
  }
}
