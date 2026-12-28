import { describe, expect, it } from 'vitest'
import { onHeadOrder, tellJog, type HeadOrder } from '../head-orders'

describe('what the page has ordered', () => {
  const told = (f: () => void) => {
    const all: HeadOrder[] = []
    const stop = onHeadOrder(o => all.push(o))
    f()
    stop()
    return all
  }
  it('a live drag: where to in the toolhead’s own places, no faster than the printer goes, and its end', () => {
    expect(told(() => tellJog('MUON_JOG X=50 Y=60.5 SPEED=300', [1, 2, 30], [0.5, 0, 0], 100))).toEqual([[{ to: [50.5, 60.5, 30], speed: 100 }]])
    expect(told(() => tellJog('MUON_JOG STOP=1', [1, 2, 30], null))).toEqual(['halt'])
  })
  it('says nothing about anything else', () => {
    expect(told(() => { tellJog('G28', [1, 2, 3], null); tellJog('MUON_JOG X=1 Y=2', [1, 2, 3], null) })).toEqual([])
  })
})
