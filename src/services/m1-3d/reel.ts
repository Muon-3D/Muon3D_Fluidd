import { SPOOL } from './look/rig'

/**
 * The spool turns while the printer prints, by as much as it says it has used: what comes off the outermost turn. It stands
 * still while nothing is printed, in a pause too, and for a person who asked for less motion. A printer that doesn't report
 * what it uses lets it turn at a print's usual pace.
 */
/** mm of filament a second, for a printer that doesn't say. */
const USUAL = 4
/** Interpolate each measured increment until the next printer report is due. */
const REPORT_MS = 250
/** Limit catch-up to a quarter radian per second after missed reports. */
const MS_PER_RADIAN = 4000
/** Estimated feed eases in over this long. */
const SOFT_MS = 900
/** Never further behind than this, radians: a long purge or a report that was missed doesn't make it race. */
const BEHIND = 0.9

export class Reel {
  private until = 0
  private shown = 0
  private to = 0
  private used: number | null = null
  private at: number | null = null

  /** How far it is turned now, radians, and whether it is on its way. `used`: mm since the print began, null when nobody says. */
  turn (printing: boolean, used: number | null, still: boolean, now: number): { angle: number, moving: boolean } {
    const ms = this.at === null ? 0 : Math.min(200, Math.max(0, now - this.at))
    this.at = now
    const before = this.used
    this.used = used
    if (!printing || still || (used !== null && before !== null && used < before)) {
      // What went through meanwhile isn't made up for.
      this.to = this.shown
      return { angle: this.shown, moving: false }
    }
    if (used === null) {
      this.to += USUAL * ms / 1000 / SPOOL.wound
      this.shown += (this.to - this.shown) * (1 - Math.exp(-ms / SOFT_MS))
      return { angle: this.shown, moving: true }
    }
    // Finish the previous sample before starting another. An unchanged counter comes to a complete rest.
    const gap = this.to - this.shown
    if (gap > 0) {
      const left = Math.max(0, this.until - now)
      this.shown += left > 0 ? gap * ms / (ms + left) : gap
    }
    if (before !== null && used > before) {
      this.to = Math.min(this.to + (used - before) / SPOOL.wound, this.shown + BEHIND)
      this.until = now + Math.max(REPORT_MS, (this.to - this.shown) * MS_PER_RADIAN)
    }
    return { angle: this.shown, moving: this.to > this.shown }
  }
}
