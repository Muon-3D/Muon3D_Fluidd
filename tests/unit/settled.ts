import { vi } from 'vitest'
import Vue from 'vue'

/** A stand-in made with vi.fn: what it was asked, and what it gave back. */
interface StandIn { mock: { calls: unknown[], results: Array<{ value: unknown }> } }

const turn = () => new Promise<void>(resolve => setTimeout(resolve))

/**
 * For a check that something does NOT happen (KAN-13965): until the point after which it could have happened. Every
 * question put to the stand-ins has been answered, the modules the code fetched on its way are in, what waited on either
 * has run and may have asked again, and the page is drawn. A first look at a condition that holds already is too early.
 *
 * A question that is never answered is left out, and so is a timer of the code's own: wait that one out by itself.
 */
export async function settled (...standIns: unknown[]) {
  const all = standIns as StandIn[]
  const asked = () => all.reduce((n, s) => n + s.mock.calls.length, 0)
  const none = Symbol('not answered')
  let quiet = 0
  while (quiet < 2) {
    const before = asked()
    await vi.dynamicImportSettled()
    for (const { value } of all.flatMap(s => s.mock.results)) {
      await Promise.race([Promise.resolve(value).catch(() => {}), turn().then(() => none)])
    }
    // A turn of the event loop: every promise chain that could run has run.
    await turn()
    await Vue.nextTick()
    quiet = asked() === before ? quiet + 1 : 0
  }
}
