import { Component, Mixins } from 'vue-property-decorator'
import MaintenanceMixin from './maintenance'
import type { ConsoleEntry } from '@/store/console/types'
import { bedMiddle, parseProbeAccuracy, probeAccuracyScript, probeVerdict, type ProbeAccuracy } from '@/services/maintenance/model'
import { meshSpan, planMove, readNoGo } from '@/services/control/safe-move'
import { M1_FULL_HEIGHT_SHAPES, M1_KEEP_OUT_SHAPES, M1_NOTCH_Z } from '@/services/control/notch-shape'
import { EventBus } from '@/eventBus'
import { plateCheckNeeded } from '@/services/jobs/plate'

/**
 * Probe accuracy: ten probes in the middle of the bed, and how repeatable the
 * heights are. The result comes from Klipper's own line in the console. Used
 * by the Probe tile on Bed and by Calibration on Health, so both ask the same
 * confirmation and go to the middle of the bed by the same no-go-aware path.
 */
@Component({})
export default class ProbeAccuracyMixin extends Mixins(MaintenanceMixin) {
  /** The newest PROBE_ACCURACY result in the console, and when it came. */
  get latest (): { result: ProbeAccuracy, time: number } | null {
    const entries = (this.$store.state.console.console as ConsoleEntry[] | undefined) ?? []
    for (let i = entries.length - 1; i >= 0; i--) {
      const result = parseProbeAccuracy(entries[i].message ?? '')
      if (result) return { result, time: entries[i].time ?? 0 }
    }
    return null
  }

  get accuracy (): ProbeAccuracy | null {
    return this.latest?.result ?? null
  }

  get verdict () {
    return probeVerdict(this.accuracy?.stddev ?? 0)
  }

  get accuracyWhen (): string {
    const t = this.latest?.time
    if (!t) return ''
    const d = new Date(t * 1000)
    return `· ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
  }

  micron (mm: number): string {
    return `${Math.round(mm * 1000)} µm`
  }

  get checking (): boolean {
    return this.hasWait(this.$waits.onProbeAccuracy)
  }

  get canCheck (): boolean {
    return 'PROBE_ACCURACY' in this.gcodeCommands && !this.checksBlocked && !this.checking
  }

  get middle (): [number, number] {
    const mesh = this.$store.state.printer.printer.configfile?.settings?.bed_mesh
    return bedMiddle(mesh?.mesh_min, mesh?.mesh_max, this.axisMin, this.axisMax)
  }

  /** A refused probe move: the same warning other refused moves show, and nothing is sent. */
  refuseProbe (reason: string) {
    EventBus.$emit(reason, { type: 'warning' })
  }

  async checkAccuracy () {
    if (!this.canCheck) return
    const target = this.maintenanceTarget
    const [x, y] = this.middle
    const ok = await this.$confirm(
      `${this.allHomed ? 'The head' : 'It homes, then the head'} goes to the middle of the bed (X${x} Y${y}) and probes there ten times. Keep the plate on and the nozzle clean.`,
      // It touches the middle of the plate ten times: the plate check first, as for a print.
      { title: 'Probe accuracy', buttonTrueText: 'Start', plateCheck: plateCheckNeeded(this.$store.state.history?.jobs) }
    )
    if (!ok || target !== this.maintenanceTarget || !this.canCheck) return
    // Config not loaded yet counts as unreadable, as for every hand move.
    const settings = this.$store.state.printer.printer.configfile?.settings
    const noGo = settings && Object.keys(settings).length ? (this.$store.getters['server/isMuonPrinter'] !== false ? readNoGo(settings.bed_mesh, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z) : readNoGo(settings.bed_mesh)) : 'invalid'
    if (noGo === 'invalid') {
      EventBus.$emit('The printer’s notch could not be read, so the probe check will not move the head. Check [bed_mesh] in printer.cfg.', { type: 'warning' })
      return
    }
    let lift: number | undefined
    let middle = this.middle
    if (noGo && !Number.isFinite(noGo.traverseZ)) {
      // A notch with no height (no_go_traverse_z missing or not above 0): there is no safe height to cross it at.
      EventBus.$emit('The printer’s notch height (no_go_traverse_z) could not be read, so the probe check will not move the head. Check [bed_mesh] in printer.cfg.', { type: 'warning' })
      return
    }
    if (noGo) {
      // Where homing leaves the head isn't known here, so with no-go regions
      // the check starts from a homed head whose height is known.
      if (!this.allHomed) {
        EventBus.$emit('Home the printer first: the way to the middle of the bed passes the notch.', { type: 'warning' })
        return
      }
      // The moves sent are built FROM the planner's step, so what is checked and what is sent cannot drift apart.
      const printer = this.$store.state.printer.printer
      const head = (printer.toolhead?.position as number[] | undefined) ?? []
      const gcodeHead = (printer.gcode_move?.gcode_position as number[] | undefined) ?? []
      const toolZ = Number(head[2])
      const offset = [0, 1, 2].map(i => Number(head[i]) - Number(gcodeHead[i]))
      if (!Number.isFinite(Number(head[0])) || !Number.isFinite(Number(head[1])) || !Number.isFinite(toolZ) || !offset.every(Number.isFinite)) return this.refuseProbe('The head position is not known.')
      const clear = noGo.traverseZ + meshSpan(printer.bed_mesh)
      const limits = { min: this.axisMin.slice(0, 3) as [number, number, number], max: this.axisMax.slice(0, 3) as [number, number, number] }
      // The target is at the crossing height or the head's own height, whichever is higher: never lowered onto the plate.
      const plan = planMove(
        { x: Number(head[0]), y: Number(head[1]), z: toolZ },
        { x: this.middle[0] + offset[0], y: this.middle[1] + offset[1], z: Math.max(toolZ, clear) },
        noGo, limits, meshSpan(printer.bed_mesh), true, true
      )
      if (!plan.ok) return this.refuseProbe(plan.reason)
      const step = plan.steps[0]
      if (plan.steps.length !== 1 || plan.lifted || step.X === undefined || step.Y === undefined || step.Z === undefined) return this.refuseProbe('The way to the middle of the bed could not be planned safely, so the probe check will not move the head.')
      const round = (v: number) => Math.round(v * 1000) / 1000
      // Sent in G-code coordinates: a lift to the planned height (only when the head is below it), then across at that height.
      if (step.Z > toolZ) lift = round(step.Z - offset[2])
      middle = [round(step.X - offset[0]), round(step.Y - offset[1])]
    }
    this.sendGcode(probeAccuracyScript(this.allHomed, middle, lift), this.$waits.onProbeAccuracy)
  }
}
