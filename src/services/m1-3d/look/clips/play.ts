import type { Look } from './look'
import type { MachineState } from './state'

/**
 * Clips: how a change the printer reports is shown moving. A clip looks at one thing in the machine's state and says where
 * everything about it stands once that has settled. The player does the rest: it moves from what is drawn now to there,
 * so a clip that is cut short by a newer state turns round where it is and never jumps. README.md beside this file says
 * how to add one.
 */
export type Values = Record<string, number>

export interface Move<V extends Values> {
  /** Its name, for the page's data attributes and tests: 'remove'. */
  name: string;
  /** The whole way, ms. Cut short, it takes the share of it that is left. */
  ms: number;
  /** It stands still so long first, ms: something else has to be out of its way (fold.ts). */
  wait?: number;
  /** And after that it waits for this to be so, but no longer than `most` ms in all. */
  until?: (machine: MachineState) => boolean;
  most?: number;
  /** Once it is so, it begins this much later, ms: that has to be seen first. */
  after?: number;
  /** Values that start here instead of where they are drawn: for something that happens anew each time, like a touch. */
  from?: Partial<V>;
}

/** What a move may depend on besides its own state: the machine as it was and is now, where its values are drawn, how much longer another clip is on its way, and how long ago its state began, ms. */
export interface Around<V extends Values = any> { was: MachineState, now: MachineState, drawn: V, busy: (clip: string) => number, since: (clip: string) => number }

export interface Clip<S = any, V extends Values = any> {
  /** Its name, for the page's data attributes, the preview and tests: 'plate'. */
  name: string;
  /** What of the machine it is about. A new value starts a move; `same` compares when that isn't a word or a number. */
  of: (machine: MachineState) => S;
  same?: (a: S, b: S) => boolean;
  /** Where its values stand once `now` has settled. `drawn`: where they are now, for a state that says nothing new ('unknown'); null at the very first. */
  rest: (now: S, drawn: V | null) => V;
  /** The way from one state to another, or null: at once. */
  move: (from: S, to: S, around: Around<V>) => Move<V> | null;
  /** What goes on by itself for as long as a state lasts, `ms` since it began: a breath, a turning fan. Null: nothing. Not asked for under reduced motion. */
  loop?: (now: S, ms: number, machine: MachineState) => Partial<V> | null;
  /** Puts the values into the picture. `was`: the state before. */
  show: (values: V, look: Look, now: S, was: S | null, machine: MachineState) => void;
  /** The state as one word, for data attributes: 'off'. */
  word: (now: S) => string;
  /** What a screen reader is told once it has changed, or ''. */
  say?: (now: S, was: S, machine: MachineState) => string;
}

/** A move never takes less, so that it can be seen, unless the whole of it is shorter. */
export const LEAST_MS = 260

export interface Playing {
  /** The state's word, and the move's name while it runs. */
  state: string;
  move: string | null;
}

export interface Played {
  look: Look;
  /** Something is on its way: draw again soon. */
  moving: boolean;
  /** Only something that goes on by itself: fewer frames do. */
  looping: boolean;
  clips: Record<string, Playing>;
}

interface Track {
  clip: Clip;
  now: any;
  was: any;
  since: number;
  /** Where the values come from and go to, and when. */
  from: Values;
  to: Values;
  start: number;
  ms: number;
  name: string | null;
  /** What it still waits for, and the soonest it may begin. */
  until?: Move<Values>['until'];
  after: number;
  soonest: number;
}

/** Starts and ends softly. */
const soft = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
/** The share of the time after which a whole move has come this share of its way: for what has to go by the clock in it. */
export function timeOf (way: number): number {
  let [lo, hi] = [0, 1]
  for (let i = 0; i < 24; i++) {
    const t = (lo + hi) / 2
    if (soft(t) < way) lo = t
    else hi = t
  }
  return (lo + hi) / 2
}

export class ClipPlayer {
  /** The person has asked for less motion: every change is there at once, and nothing goes on by itself. */
  reducedMotion = false
  private readonly tracks: Track[]
  private machine: MachineState | null = null
  /** What the printer said last while it was heard. */
  private known: MachineState | null = null
  private told = ''
  /** Since when the machine has been stopped: everything on its way stands still from then on, but for the word of the stop itself. */
  private stoppedAt: number | null = null

  constructor (clips: readonly Clip[]) {
    this.tracks = clips.map(clip => ({ clip, now: undefined, was: null, since: 0, from: {}, to: {}, start: 0, ms: 0, name: null, after: 0, soonest: 0 }))
  }

  /** The state it shows, or null before the first: what was heard last, while nothing is heard (`heard` is false then). */
  get last (): MachineState | null {
    return this.machine
  }

  /** Another machine, or another story: the next state is simply there, like the very first. */
  forget (): void {
    this.machine = this.known = this.stoppedAt = null
    this.told = ''
  }

  /**
   * The machine as the printer says it is now. The first one is simply there; from then on what changes moves. While
   * nothing is heard (no connection, a restart), everything stays as it was heard last, and only `activity` says so: a hot
   * nozzle doesn't look cold, a fault isn't over, a print isn't gone because nobody can tell any more.
   */
  set (told: MachineState, now: number): void {
    if (told.heard) this.known = told
    const machine: MachineState = told.heard || !this.known ? told : { ...this.known, activity: told.activity, heard: false }
    const first = !this.machine
    if (machine.activity === 'stopped') this.stoppedAt ??= now
    // Only the printer itself can end it, by saying that it runs: not that it isn't heard any more (unplugged after its stop),
    // nor that it is starting and can't say yet what it is doing.
    else if (this.stoppedAt !== null && machine.heard && machine.activity !== 'unknown') this.goOn(now)
    const around = { was: this.machine ?? machine, now: machine, busy: (name: string) => this.busy(name, now), since: (name: string) => now - (this.tracks.find(t => t.clip.name === name)?.since ?? now) }
    this.machine = machine
    for (const t of this.tracks) {
      const { clip } = t
      if (now < t.start && t.until?.(machine)) {
        t.start = Math.max(now + t.after, t.soonest)
        t.until = undefined
      }
      const next = clip.of(machine)
      if (!first && (clip.same ? clip.same(t.now, next) : t.now === next)) continue
      const drawn = first ? null : this.valuesOf(t, this.standsAt(t, now))
      const to = clip.rest(next, drawn)
      const move = first || this.reducedMotion ? null : clip.move(t.now, next, { ...around, drawn: drawn! })
      // How much of the way there is still to go: from where it is drawn, against the whole way between the two.
      const from: Values = { ...(drawn ?? to), ...move?.from }
      const whole = first ? to : clip.rest(t.now, drawn)
      const left = Math.max(0, ...Object.keys(to).map(k => {
        const way = Math.abs(to[k] - (move?.from?.[k] ?? whole[k]))
        return way > 1e-6 ? Math.min(1, Math.abs(to[k] - from[k]) / way) : from[k] === to[k] ? 0 : 1
      }))
      if (!first) {
        const said = clip.say?.(next, t.now, machine)
        if (said) this.told = said
      }
      Object.assign(t, {
        was: first ? null : t.now,
        now: next,
        since: now,
        from,
        to,
        start: left > 0 && move ? now + (move.until && !move.until(machine) ? Math.max(move.most ?? 0, move.wait ?? 0) : move.wait ?? 0) : now,
        until: move?.until?.(machine) ? undefined : move?.until,
        after: move?.after ?? 0,
        soonest: now + (move?.wait ?? 0),
        ms: move && left > 0 ? Math.max(Math.min(LEAST_MS, move.ms), move.ms * left) : 0,
        name: move && left > 0 ? move.name : null
      })
    }
  }

  /** What to draw now: the clips' changes laid on `look`, which carries what is live. */
  frame (now: number, look: Look): Played {
    const clips: Record<string, Playing> = {}
    let moving = false
    let looping = false
    if (this.machine) {
      for (const t of this.tracks) {
        // A stop: what was on its way stays where it was at that moment. Nothing may look as if the machine still moved.
        const at = this.standsAt(t, now)
        const held = this.halted && t.clip.name !== 'activity'
        const values = this.valuesOf(t, at)
        const under = this.runs(t, at)
        if (under) moving ||= !held
        else if (t.name) t.name = null
        const more = this.reducedMotion ? null : t.clip.loop?.(t.now, at - t.since, this.machine)
        if (more) {
          looping ||= !held
          Object.assign(values, more)
        }
        t.clip.show(values, look, t.now, t.was, this.machine)
        // Shown as it was heard last, but not called so: nobody knows it now.
        const old = !this.machine.heard && t.clip.name !== 'activity'
        clips[t.clip.name] = { state: old ? 'unknown' : t.clip.word(t.now), move: under ? t.name : null }
      }
    }
    return { look, moving, looping, clips }
  }

  /** The newest sentence for a screen reader; the page says it when it changes. */
  get words (): string {
    return this.told
  }

  /** The machine has been stopped, and hasn't said since that it runs again. */
  get halted (): boolean {
    return this.stoppedAt !== null
  }

  /** The moment a clip is drawn at: after a stop, that of the stop; not for the word of the stop itself. */
  private standsAt (t: Track, now: number): number {
    return this.stoppedAt !== null && t.clip.name !== 'activity' ? Math.min(now, this.stoppedAt) : now
  }

  /** The machine is no longer stopped: what stood still goes on from there. */
  private goOn (now: number): void {
    for (const t of this.tracks) {
      if (t.clip.name === 'activity') continue
      // What was told meanwhile begins now.
      const stood = now - Math.max(this.stoppedAt!, t.since)
      t.start += stood
      t.soonest += stood
      t.since += stood
    }
    this.stoppedAt = null
  }

  private busy (name: string, now: number): number {
    const t = this.tracks.find(t => t.clip.name === name)
    return t && this.runs(t, now) ? t.start + t.ms - now : 0
  }

  private runs (t: Track, now: number): boolean {
    return !this.reducedMotion && t.ms > 0 && now - t.start < t.ms
  }

  private valuesOf (t: Track, now: number): Values {
    if (!this.runs(t, now)) return { ...t.to }
    const k = soft(Math.max(0, now - t.start) / t.ms)
    const out: Values = {}
    for (const [key, to] of Object.entries(t.to)) out[key] = t.from[key] + (to - t.from[key]) * k
    return out
  }
}
