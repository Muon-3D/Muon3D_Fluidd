import type { HeadWay } from '@/services/control/head-orders'
import type { MotionReport, Vec3 } from './motion'

/**
 * A move this page has just ordered. The printer begins it about a quarter of a second later and reports four times a second,
 * so a picture that waits for the reports starts late and ends late. This one starts with the order: the way is known, and the
 * speed. The reports then say how far behind the order the printer is, and the picture falls back to that, always forward.
 *
 * It ends, and the reports alone count again, once the printer says it is there; when it is somewhere else than on that way (it
 * stopped before a limit, or went round something); and when it hasn't begun after a while (it refused, or was busy).
 */
/** So long after the order the picture starts by itself, ms. */
export const LEAD_MS = 60
/** Not begun by then: it won't, ms. */
export const GIVE_UP_MS = 1100
/** Standing still for so long, it stays there: the next report would have come, ms. */
const STANDS_MS = 400
/** Further from the way than this, the printer goes another, mm. */
const ASIDE_MM = 4
/** So near it is there, mm. */
const THERE_MM = 0.3
/** The picture may lose this much time against the clock while it falls back: it slows down, it never stops or turns. */
const FALL_BACK = 0.6
const STEP_MS = 8
/** A live drag's moves the printer has taken on before it stops (Klipper's muon_jog lead_time), ms. */
const TAKEN_ON_MS = 300

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const length = (a: Vec3) => Math.hypot(a[0], a[1], a[2])

export class OrderedMove {
  /** Where the head is on that way by the order's own clock, every STEP_MS from its beginning. */
  private readonly way: Vec3[]
  private goal: Array<{ to: Vec3, speed: number }>
  private lag = LEAD_MS
  private lagTo = LEAD_MS
  private last: number
  private begun = false
  private halted = false
  private stands = Infinity
  over = false

  constructor (from: Vec3, path: HeadWay, private readonly at: number) {
    this.way = [[...from]]
    this.goal = path.map(leg => ({ ...leg }))
    this.last = at
  }

  /** A live drag goes on: from now on the head makes for this place instead. */
  turn (path: HeadWay, now: number): void {
    this.lay(now)
    this.halted = false
    this.stands = Infinity
    this.goal = path.map(leg => ({ ...leg }))
  }

  /** The drag has ended: the printer stops within what it has already taken on, a little further along the way. */
  halt (now: number): void {
    this.lay(now)
    const n = Math.ceil((now - this.lagTo + TAKEN_ON_MS - this.at) / STEP_MS)
    this.way.length = Math.max(1, Math.min(this.way.length, n))
    this.goal = [{ to: this.way[this.way.length - 1], speed: 1 }]
    this.halted = true
  }

  /** The way as it is by the order's clock at `now`. */
  private lay (now: number): void {
    const n = Math.floor((now - this.at) / STEP_MS)
    while (this.way.length <= n) {
      let here = this.way[this.way.length - 1]
      let left = STEP_MS / 1000
      while (this.goal.length && left > 0) {
        const { to, speed } = this.goal[0]
        const d = length(sub(to, here))
        if (d <= left * speed) {
          here = to
          left -= d / speed
          // The last one stays: a drag that is held still is still under way.
          if (this.goal.length === 1) break
          this.goal.shift()
        } else {
          const k = left * speed / d
          here = [here[0] + (to[0] - here[0]) * k, here[1] + (to[1] - here[1]) * k, here[2] + (to[2] - here[2]) * k]
          left = 0
        }
      }
      this.way.push(here)
    }
  }

  private placeAt (t: number): Vec3 {
    const f = Math.max(0, (t - this.at) / STEP_MS)
    const i = Math.min(this.way.length - 1, Math.floor(f))
    const [a, b] = [this.way[i], this.way[Math.min(this.way.length - 1, i + 1)]]
    const k = Math.min(1, f - i)
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
  }

  /** The printer has said where it is: how far behind the order that is. */
  observe (r: MotionReport): void {
    if (this.over) return
    this.lay(r.at)
    // The newest moment at which the order was there: a head at rest has been there for long.
    let [best, behind] = [Infinity, 0]
    for (let i = Math.min(this.way.length - 1, Math.floor((r.at - this.at) / STEP_MS)); i >= 0; i--) {
      const d = length(sub(this.way[i], r.live))
      if (d < best - 0.05) {
        best = d
        behind = r.at - (this.at + i * STEP_MS)
      }
    }
    const start = this.way[0]
    const away = length(sub(r.live, start))
    if (r.velocity > 1 && away > 0.2) this.begun = true
    if (best > ASIDE_MM) this.over = true
    else if (this.begun) {
      this.lagTo = Math.max(LEAD_MS, behind)
      const goal = this.goal[this.goal.length - 1].to
      if (r.velocity === 0 && (this.halted || length(sub(r.live, goal)) <= THERE_MM)) this.over = true
      // It stands somewhere on the way: at a corner, or for good, and then nothing more is reported.
      this.stands = r.velocity === 0 ? r.at : Infinity
    }
  }

  /** Where to draw the head at `now`, or null once the reports alone count. */
  step (now: number): Vec3 | null {
    if (this.over) return null
    if ((!this.begun && now - this.at > GIVE_UP_MS) || now - this.stands > STANDS_MS) {
      this.over = true
      return null
    }
    this.lay(now)
    const by = Math.max(0, now - this.last) * FALL_BACK
    this.last = now
    this.lag += Math.max(-by, Math.min(by, this.lagTo - this.lag))
    return this.placeAt(now - this.lag)
  }

  /** Whether the picture still has some way to go. */
  get moving (): boolean {
    return !this.over
  }
}
