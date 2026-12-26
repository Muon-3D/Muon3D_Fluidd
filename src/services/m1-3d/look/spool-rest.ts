import type { Frame } from './engine'

/**
 * Drawing the turning spool anew takes longer than this (ms) on a computer that has better things to do: there it stands
 * still while it prints, and the head and the print get what there is.
 */
export const REEL_MS = 60

export class SpoolRest {
  private slow = 0
  private stands: number | null = null

  /** The spool was drawn anew for this frame, and that took so long (0: it wasn't). Once is chance, twice is the computer. */
  took (ms: number, f: Frame): void {
    if (ms > REEL_MS && ++this.slow > 1) this.stands ??= f.reeled ?? 0
  }

  /** The frame as it is to be drawn: with the spool where it stopped, but for what loading and unloading turn it. */
  of (f: Frame): Frame {
    return this.stands === null ? f : { ...f, reeling: false, look: { ...f.look, reel: f.look.reel - (f.reeled ?? 0) + this.stands } }
  }
}
