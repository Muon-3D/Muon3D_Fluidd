/**
 * What this page has just sent the toolhead to do, for whatever draws it (the 3D view): the printer's own reports come four
 * times a second and begin a while after the order. Only told, never asked: nothing here sends, holds or stops a move.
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

export function tellHeadOrder (order: HeadOrder): void {
  heard.forEach(f => f(order))
}

/** A live drag's line (jog-stream.ts), as an order from `here`; `offset` from G-code places to the toolhead's, `fastest` the printer's own limit. */
export function tellJog (script: string, here: ArrayLike<number>, offset: ArrayLike<number> | null, fastest = Infinity): void {
  if (!script.startsWith('MUON_JOG')) return
  if (script.includes('STOP=1')) return tellHeadOrder('halt')
  const word = (name: string) => {
    const v = new RegExp(`\\b${name}=(-?[\\d.]+)`).exec(script)
    return v ? Number(v[1]) : null
  }
  const to = ['X', 'Y', 'Z'].map((a, i) => {
    const v = word(a)
    return v === null ? Number(here[i]) : v + Number(offset?.[i] ?? 0)
  }) as Place3
  const speed = Math.min(word('SPEED') ?? 0, fastest)
  if (speed > 0 && to.every(Number.isFinite)) tellHeadOrder([{ to, speed }])
}
