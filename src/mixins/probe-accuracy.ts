import { Component, Mixins } from 'vue-property-decorator'
import MaintenanceMixin from './maintenance'
import type { ConsoleEntry } from '@/store/console/types'
import { bedMiddle, parseProbeAccuracy, probeAccuracyScript, probeVerdict, type ProbeAccuracy } from '@/services/maintenance/model'
import { meshSpan } from '@/services/control/safe-move'
import { CHANGED, explain, runMovement } from '@/services/control/movement'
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

  async checkAccuracy () {
    if (!this.canCheck) return
    const target = this.maintenanceTarget
    const [x, y] = this.middle
    const ok = await this.$confirm(
      `${this.allHomed ? 'The head' : 'It homes, then the head'} goes to the middle of the bed (X${x} Y${y}) and probes there ten times. Keep the plate on and the nozzle clean.`,
      // It touches the middle of the plate ten times: the plate check first, as for a print.
      { title: 'Probe accuracy', buttonTrueText: 'Start', plateCheck: plateCheckNeeded(this.$store.state.history?.jobs) }
    )
    if (!ok) return
    const refusal = () => target !== this.maintenanceTarget || !this.canCheck || this.middle[0] !== x || this.middle[1] !== y
      ? this.checksBlocked || CHANGED
      : ''
    if (refusal()) return explain(this, refusal())
    runMovement(this, 'home', () => this.probeAt(x, y), { label: 'Probe accuracy', uncertain: true, refusal })
  }

  probeAt (x: number, y: number) {
    // Config not loaded yet counts as unreadable, as for every hand move.
    const noGo = this.noGo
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
      const printer = this.$store.state.printer.printer
      const head = printer.toolhead?.position
      const gcode = printer.gcode_move?.gcode_position
      const offset = this.gcodeOffset
      if (!offset || ![0, 1, 2].every(i => Number.isFinite(head?.[i]) && Number.isFinite(gcode?.[i]))) {
        return this.refuseMove('The head position is not known.')
      }
      const [realX, realY] = [x + offset[0], y + offset[1]]
      // The probe descends at the destination. Check that point at plate height as well as the crossing.
      const down = this.planHandMove([realX, realY, this.axisMin[2]])
      if (!down.ok) return this.refuseMove(down.reason)
      const clear = noGo.traverseZ + meshSpan(printer.bed_mesh)
      const trip = this.planHandMove([realX, realY, Math.max(head[2], clear)])
      if (!trip.ok) return this.refuseMove(trip.reason)
      // The manual planner returns G-code coordinates. A crossing may have a separate vertical first step.
      const first = trip.steps[0]
      const across = trip.steps[trip.steps.length - 1]
      if (first.Z === undefined || trip.steps.length > 2) return this.refuseMove('Check the way to the middle of the bed.')
      if (first.Z > gcode[2]) lift = first.Z
      middle = [across.X ?? gcode[0], across.Y ?? gcode[1]]
    } else {
      // Without regions, the planner still checks travel. Homing can precede the move as before.
      const trip = this.planHandMove([x, y, this.axisMin[2]])
      if (!trip.ok) return this.refuseMove(trip.reason)
      const step = trip.steps[0]
      if (step.X === undefined || step.Y === undefined) return this.refuseMove('Check the way to the middle of the bed.')
      middle = [step.X, step.Y]
    }
    this.sendGcode(probeAccuracyScript(this.allHomed, middle, lift), this.$waits.onProbeAccuracy)
  }
}
