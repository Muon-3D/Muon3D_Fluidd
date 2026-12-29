/**
 * What this page has just sent the toolhead to do, for whatever draws it (the 3D view): the printer's own reports come four
 * times a second and begin a while after the order. Only told, never asked: nothing here sends, holds or stops a move, and
 * nothing that goes wrong here or in the drawing reaches those who do (KAN-14588).
 */
export type Place3 = [number, number, number]
/** The places it goes to, one after the other, mm, and how fast, mm/s. */
export type HeadWay = ReadonlyArray<{ to: Place3, speed: number }>
/** 'halt': a live drag has ended; the head stops within a moment, wherever it is. */
export type HeadOrder = HeadWay | 'halt'

const heard = new Set<(order: HeadOrder) => void>()

export function onHeadOrder (f: (order: HeadOrder) => void): () => void {
  heard.add(f)
  return () => { heard.delete(f) }
}

/** Does it, and keeps to itself what goes wrong: whoever calls has a move to lock or a drag to end after this. */
function quietly (what: () => void): void {
  try {
    what()
  } catch (e) {
    console.warn('[m1] the drawn toolhead was not told of an order', e)
  }
}

/** `order` may be a function that works it out; null: nothing to tell. */
export function tellHeadOrder (order: HeadOrder | (() => HeadOrder | null)): void {
  quietly(() => {
    const told = typeof order === 'function' ? order() : order
    if (told) heard.forEach(f => quietly(() => f(told)))
  })
}

/** What a drag's line is worked out from: where the toolhead is, `offset` from G-code places to its own, `fastest` the printer's own limit. */
export interface JogFrom { here: ArrayLike<number>, offset: ArrayLike<number> | null, fastest?: number }

/** A live drag's line (jog-stream.ts), as an order. `from` is asked in here, so that nothing about it can go wrong where the line is sent. */
export function tellJog (script: string, from: () => JogFrom): void {
  tellHeadOrder(() => {
    if (!script.startsWith('MUON_JOG')) return null
    if (script.includes('STOP=1')) return 'halt'
    const { here, offset, fastest = Infinity } = from()
    const word = (name: string) => {
      const v = new RegExp(`\\b${name}=(-?[\\d.]+)`).exec(script)
      return v ? Number(v[1]) : null
    }
    const to = ['X', 'Y', 'Z'].map((a, i) => {
      const v = word(a)
      return v === null ? Number(here[i]) : v + Number(offset?.[i] ?? 0)
    }) as Place3
    const speed = Math.min(word('SPEED') ?? 0, fastest)
    return speed > 0 && to.every(Number.isFinite) ? [{ to, speed }] : null
  })
}
