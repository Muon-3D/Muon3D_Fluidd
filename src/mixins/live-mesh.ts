import { Component } from 'vue-property-decorator'
import MaintenanceMixin from './maintenance'
import { running } from '@/services/maintenance/running'
import { probeCount } from '@/services/maintenance/model'
import { liveHeater } from '@/services/heater'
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

/** Only the bed views and the live model need to reconstruct the grid from probe readings. */
@Component({})
export default class LiveMeshMixin extends MaintenanceMixin {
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
        bed: liveHeater(this.$store, 'heater_bed'),
        words: this
      })
    }
  }
}
