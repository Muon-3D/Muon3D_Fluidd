import { checkedCommand } from '@/services/control/checked-command'
import { CHANGED, explain } from '@/services/control/movement'
import { Component, Mixins } from 'vue-property-decorator'
import ControlMixin from './control'
import DevGuardMixin from './dev-guard'
import { Waits } from '@/globals'
import { activeSlug } from '@/services/printer-pages'
import { running } from '@/services/maintenance/running'
import { plateCheckNeeded } from '@/services/jobs/plate'
import { meshFigures } from '@/services/maintenance/heatmap'
import { levelMesh } from '@/services/maintenance/mesh-level'
import {
  checkCommand,
  checkProduced,
  checkStatus,
  touchesPlate,
  meshSummary,
  probeCount,
  type CheckEvidence,
  type CheckId,
  type CheckStatus,
  type MeshSummary
} from '@/services/maintenance/model'
import type { ConsoleEntry } from '@/store/console/types'
import {
  choosePlan,
  homingTouches,
  liveGrid,
  meshLayout,
  meshPoints,
  meshProgress,
  parseProbeLine,
  planFrom,
  planFromSettings,
  type MeshPlan,
  type MeshPoint,
  type MeshProgress,
  type ProbeTouch
} from '@/services/maintenance/live-probe'

/** A bed measurement under way, as far as it has got. */
export interface MeshRun {
  points: MeshPoint[];
  /** Every point it will touch, or null when the printer doesn't say. */
  plan: MeshPlan | null;
  /** Rows by Y ascending, cells by X ascending; null where not touched yet. */
  grid: Array<Array<number | null>>;
  progress: MeshProgress;
  /** Every touch of the plate so far, homing included, for the live M1. */
  touches: ProbeTouch[];
}

/** A pause between touches longer than this ends a measurement the printer began by itself. */
const AUTO_GAP_S = 90

export interface CheckRow {
  id: CheckId;
  title: string;
  description: string;
  icon: string;
  status: CheckStatus;
  /** What the button says: Run, or Check for the one you adjust by hand. */
  action: string;
  /** The G-code, or null when the printer can't run the check. */
  gcode: string | null;
  wait: string;
  /** What the confirmation says before it starts. */
  confirm: string;
}

interface CheckInfo {
  id: CheckId;
  title: string;
  description: string;
  icon: string;
  action: string;
  wait: string;
  /** What to say before it starts; `gcode` is what will run. */
  confirm: (nozzle: number, gcode: string) => string;
}

const CHECKS: CheckInfo[] = [
  {
    id: 'bedMesh',
    title: 'Bed mesh calibrate',
    description: 'Measures the plate at a grid of points.',
    icon: 'mesh',
    action: 'Run',
    wait: Waits.onMeshCalibrate,
    confirm: () => 'It homes, then touches the plate at every point of the mesh. Keep the plate on and the nozzle clean.'
  },
  {
    id: 'firstLayer',
    title: 'First layer height',
    description: "How close the nozzle starts to the plate. Too high and prints don't stick; too low and they scrape.",
    icon: 'firstLayer',
    action: 'Check',
    wait: Waits.onProbeCalibrate,
    confirm: () => 'It homes and brings the nozzle down to the plate, then you lower it until a sheet of paper just drags under it.'
  },
  {
    id: 'shaper',
    title: 'Resonance test',
    description: 'Lets it print fast without ripples. Run it again after moving the printer to a new table.',
    icon: 'pulse',
    action: 'Run',
    wait: Waits.onShaperCalibrate,
    confirm: () => "It homes, then shakes the toolhead to measure how the printer rings. It's loud for a few minutes."
  },
  {
    id: 'pid',
    title: 'Heater tuning',
    description: 'Keeps the nozzle steady at its temperature.',
    icon: 'thermometer',
    action: 'Run',
    wait: Waits.onPidCalibrate,
    confirm: (nozzle, gcode) => gcode.startsWith('PID_CALIBRATE')
      ? `It heats the nozzle to ${nozzle}°C and lets it cool a few times. Don't touch the nozzle while it runs.`
      : "It heats the nozzle and lets it cool a few times, the printer's own way. Don't touch the nozzle while it runs."
  }
]

/**
 * Maintenance's state: each check, when it last ran here and whether it's
 * due, running one, and the bed mesh. A run counts once Klipper has its
 * result (a new mesh, or a setting waiting to be saved), so a check stopped
 * halfway isn't recorded as done.
 */
@Component({})
export default class MaintenanceMixin extends Mixins(ControlMixin, DevGuardMixin) {
  get maintenanceTarget (): string { return this.panelTarget }

  get gcodeCommands (): Record<string, unknown> {
    return (this.$store.state.printer.printer.gcode?.commands as Record<string, unknown> | undefined) ??
      (this.$store.getters['printer/getAvailableCommands'] as Record<string, unknown>) ?? {}
  }

  get lastRun (): Record<string, number> {
    return this.$store.state.config.uiSettings.maintenance?.lastRun ?? {}
  }

  /** The nozzle temperature heater tuning uses: the material set now, else PLA's, else 215°C. */
  get tuneTemperature (): number {
    const pla = this.materials.find(m => /^pla\b/i.test(m.name))
    return Math.round(this.material?.nozzle ?? pla?.nozzle ?? 215)
  }

  get checks (): CheckRow[] {
    const now = Date.now()
    const context = { commands: this.gcodeCommands, homed: this.allHomed, nozzleTarget: this.tuneTemperature, pidFallback: !this.devOnlyLocked }
    return CHECKS
      .map(info => ({
        id: info.id,
        title: info.title,
        description: info.description,
        icon: info.icon,
        action: info.action,
        wait: info.wait,
        status: checkStatus(info.id, this.lastRun[info.id], now),
        gcode: checkCommand(info.id, context),
        confirm: info.confirm(this.tuneTemperature, checkCommand(info.id, context) ?? '')
      }))
      .filter(row => row.gcode !== null || (row.id === 'shaper' && !!this.$store.state.printer.printer.configfile?.settings?.input_shaper))
  }

  get dueCount (): number {
    return this.checks.filter(c => c.status.due).length
  }

  /** The check running now: its wait is up, or the paper test is open. */
  get runningId (): CheckId | null {
    const row = this.checks.find(c => this.hasWait(c.wait))
    if (row) return row.id
    return this.isManualProbeActive ? 'firstLayer' : null
  }

  /** Why no check can start now, or '' when one can. */
  get checksBlocked (): string {
    if (!this.controlReady) return this.controlLock
    if (!this.klippyReady) return 'The printer isn\'t ready.'
    if (this.printerBusy || this.printerState === 'loading') return 'Wait until the printer is idle.'
    if (this.runningId) return 'Another check is running.'
    return ''
  }

  get evidence (): CheckEvidence {
    return {
      mesh: JSON.stringify(this.$store.state.printer.printer.bed_mesh?.probed_matrix ?? []),
      pending: (this.$store.getters['printer/getSaveConfigPendingItems'] as CheckEvidence['pending']) ?? {}
    }
  }

  async runCheck (row: CheckRow) {
    const code = row.gcode
    if (!code || this.checksBlocked) return explain(this, this.checksBlocked || CHANGED)
    const target = this.maintenanceTarget
    // Levelling and first layer height drive the nozzle onto the plate: the plate check first, as for a print.
    const plateCheck = touchesPlate(row.id) && plateCheckNeeded(this.$store.state.history?.jobs)
    const ok = await this.$confirm(row.confirm, { title: row.title, buttonTrueText: 'Start', plateCheck })
    if (!ok) return
    const current = () => target === this.maintenanceTarget && !this.checksBlocked && this.checks.find(c => c.id === row.id)?.gcode === code
    if (!current()) return explain(this, this.checksBlocked || CHANGED)
    checkedCommand(this, code, {
      label: row.title,
      current,
      send: line => {
        if (line.includes(code.split('\n').at(-1)!)) {
          running.check = { id: row.id, printer: activeSlug(), target, startedAt: Date.now(), before: this.evidence, homeFirst: /(^|\n)G28\b/.test(line) }
        }
        this.sendGcode(line, row.wait)
      }
    })
  }

  /** Records the running check once Klipper has its result. */
  recordIfDone () {
    const check = running.check
    if (!check || check.printer !== activeSlug() || check.target !== this.maintenanceTarget) return
    if (!checkProduced(check.id, check.before, this.evidence)) return
    running.check = null
    this.$store.dispatch('config/saveByPath', {
      path: 'uiSettings.maintenance.lastRun',
      value: { ...this.lastRun, [check.id]: Date.now() },
      server: true
    })
  }

  get mesh (): number[][] {
    return (this.$store.state.printer.printer.bed_mesh?.probed_matrix as number[][] | undefined) ?? []
  }

  /**
   * The mesh as shown: each point off the plane that fits it best, so the
   * plate's warp and not its tilt, which the printer follows (KAN-722).
   */
  get warp (): number[][] {
    return levelMesh(this.mesh)?.residuals ?? this.mesh
  }

  /** How far the fitted plane rises across the plate, in mm; what the figures and colours leave out. */
  get meshTilt (): number {
    return levelMesh(this.mesh)?.tilt ?? 0
  }

  get meshSummary (): MeshSummary | null {
    return meshSummary(this.mesh)
  }

  /**
   * Whether the printer holds a measured mesh. Klipper reports a cleared or
   * never-loaded mesh as `[[]]` (one empty row), so this asks for a value, not a length.
   */
  get meshMeasured (): boolean {
    return meshFigures(this.mesh) !== null
  }

  /** Whether a mesh is loaded, so moves follow it. */
  get meshInUse (): boolean {
    return !!this.$store.state.printer.printer.bed_mesh?.profile_name
  }

  /** The mesh's points across and deep, from the printer's settings. */
  get meshSize (): [number, number] | null {
    const settings = this.$store.state.printer.printer.configfile?.settings?.bed_mesh
    return probeCount(settings?.probe_count) ??
      (this.meshMeasured ? [this.mesh[0].length, this.mesh.length] : null)
  }

  get measuring (): boolean {
    return this.hasWait(Waits.onMeshCalibrate)
  }

  /**
   * The plate touches of the measurement under way: since Level the bed was
   * pressed here, or, for one the printer began by itself (a print's start,
   * a macro, the console), since the run of touches it is in began, while
   * the printer is still busy.
   */
  get probeTouches (): ProbeTouch[] {
    const entries = this.$store.state.console.console as ConsoleEntry[]
    const check = running.check
    if (this.measuring && check && check.id === 'bedMesh') {
      const since = Math.floor(check.startedAt / 1000) - 1
      return entries
        .filter(e => (e.time ?? 0) >= since)
        .map(e => parseProbeLine(e.message, e.time ?? 0))
        .filter((t): t is ProbeTouch => t !== null)
    }
    if (this.$store.state.printer.printer.idle_timeout?.state !== 'Printing') return []
    const touches: ProbeTouch[] = []
    for (let i = entries.length - 1; i >= 0; i--) {
      const touch = parseProbeLine(entries[i].message, entries[i].time ?? 0)
      if (!touch) continue
      if (touches.length && touches[0].time - touch.time > AUTO_GAP_S) break
      touches.unshift(touch)
    }
    const now = Date.now() / 1000
    return touches.length && now - touches[touches.length - 1].time <= AUTO_GAP_S ? touches : []
  }

  /** The bed measurement under way, or null: what it is doing, and the grid so far. */
  get meshRun (): MeshRun | null {
    const touches = this.probeTouches
    if (!this.measuring && !touches.some(t => t.kind === 'touch')) return null
    const points = meshPoints(touches)
    const settings = this.$store.state.printer.printer.configfile?.settings?.bed_mesh
    const plan = choosePlan(points, [
      planFrom(this.$store.state.printer.printer['gcode_macro _BED_MESH_PLAN']?.points),
      planFromSettings(settings?.mesh_min, settings?.mesh_max, probeCount(settings?.probe_count))
    ])
    const layout = meshLayout(plan ? plan.map(([x, y]) => ({ x, y })) : points)
    const bed = this.$store.state.printer.printer.heater_bed
    return {
      points,
      plan,
      grid: liveGrid(points, layout),
      touches,
      progress: meshProgress({
        points,
        total: plan ? plan.length : null,
        homingTouches: homingTouches(touches),
        homedAtStart: !(running.check?.homeFirst ?? !this.allHomed),
        bed: bed ? { temperature: bed.temperature, target: bed.target } : null
      })
    }
  }

  /** Lifetime printing hours, from the print history. */
  get printHours (): number | null {
    if (!this.$store.getters['server/componentSupport']('history')) return null
    const seconds = this.$store.getters['history/getRollUp']?.total_print_time as number | undefined
    return seconds === undefined ? null : Math.round(seconds / 3600)
  }

  /** Prints on this printer's record, from the print history. */
  get printCount (): number | null {
    if (!this.$store.getters['server/componentSupport']('history')) return null
    const jobs = this.$store.getters['history/getRollUp']?.total_jobs as number | undefined
    return typeof jobs === 'number' ? jobs : null
  }

  get saveConfigPending (): boolean {
    return this.$store.getters['printer/getSaveConfigPending'] as boolean
  }

  /** Why Save can't run now, or '' when it can: SAVE_CONFIG restarts Klipper, which ends a print, paused or not. */
  get saveBlocked (): string {
    if (!this.controlReady) return this.controlLock
    if (this.restartRefusal) return this.restartRefusal
    if (this.printerPrinting || this.printerPaused) return 'Not while printing.'
    if (this.hasWait(this.$waits.onSaveConfig)) return 'Saving…'
    return ''
  }

  async saveResults () {
    if (!this.saveConfigPending || this.saveBlocked) return
    if (await this.confirmCommandRestart('save') && this.saveConfigPending && !this.saveBlocked) this.sendGcode('SAVE_CONFIG', this.$waits.onSaveConfig)
  }
}
