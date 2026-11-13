import { describe, expect, it, beforeEach } from 'vitest'
import type { InstanceConfig } from '@/store/config/types'
import { forgetRemoved, rememberRemoved, removedState, takeRemoved } from '../removed'

const inst = (n: string) => ({ name: n, apiUrl: `http://${n}:7125` }) as unknown as InstanceConfig

describe('removed printer (Undo)', () => {
  beforeEach(() => forgetRemoved())

  it('remove makes it pending and opens the toast', () => {
    rememberRemoved({ name: 'Bravo', entries: [{ instance: inst('b'), index: 1 }] })
    expect(removedState.open).toBe(true)
    expect(removedState.removed?.name).toBe('Bravo')
  })

  it('undo hands the printers back at their old positions, lowest first, and clears', () => {
    rememberRemoved({ name: 'Bravo', entries: [{ instance: inst('c'), index: 3 }, { instance: inst('b'), index: 1 }] })
    const back = takeRemoved()
    expect(back.map(x => x.index)).toEqual([1, 3])
    expect(back[0].instance.apiUrl).toBe('http://b:7125')
    expect(removedState.open).toBe(false)
    expect(removedState.removed).toBeNull()
  })

  it('undo with nothing pending restores nothing', () => {
    expect(takeRemoved()).toEqual([])
  })

  it('timeout clears it, so a later undo restores nothing', () => {
    rememberRemoved({ name: 'Bravo', entries: [{ instance: inst('b'), index: 1 }] })
    forgetRemoved()
    expect(removedState.open).toBe(false)
    expect(removedState.removed).toBeNull()
    expect(takeRemoved()).toEqual([])
  })
})
