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
    expect(told(() => tellJog('MUON_JOG X=50 Y=60.5 SPEED=300', () => ({ here: [1, 2, 30], offset: [0.5, 0, 0], fastest: 100 })))).toEqual([[{ to: [50.5, 60.5, 30], speed: 100 }]])
    expect(told(() => tellJog('MUON_JOG STOP=1', () => ({ here: [1, 2, 30], offset: null })))).toEqual(['halt'])
  })
  it('says nothing about anything else', () => {
    expect(told(() => { tellJog('G28', () => ({ here: [1, 2, 3], offset: null })); tellJog('MUON_JOG X=1 Y=2', () => ({ here: [1, 2, 3], offset: null })) })).toEqual([])
  })
})
