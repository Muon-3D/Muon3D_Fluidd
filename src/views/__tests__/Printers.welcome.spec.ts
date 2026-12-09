import { describe, expect, it } from 'vitest'
import Printers from '../Printers.vue'

// The first run (frame 2.11) lists what has answered, so it stays up while found printers exist.
type Found = { entry: { row?: { action: string } } }
const open: Found = { entry: { row: { action: 'open' } } }
const showWelcome = (page: { welcome: boolean, counts: { printers: number }, found: Found[], printingNow?: unknown[] }): boolean => {
  const computed = (Printers as unknown as { options: { computed: Record<string, { get?: () => boolean } | (() => boolean)> } }).options.computed
  const entry = computed.showWelcome
  const get = typeof entry === 'function' ? entry : entry.get!
  return get.call({ page: { printingNow: [], ...page } })
}

describe('Printers: when the first run shows', () => {
  it('shows with no printers and nothing found', () => {
    expect(showWelcome({ welcome: false, counts: { printers: 0 }, found: [] })).toBe(true)
  })

  it('stays up while printers that answered are listed, with no printer of your own', () => {
    expect(showWelcome({ welcome: false, counts: { printers: 0 }, found: [open, open] })).toBe(true)
  })

  it('gives way to the printers page once there is a printer', () => {
    expect(showWelcome({ welcome: false, counts: { printers: 1 }, found: [open] })).toBe(false)
  })

  it('keeps the printers page for a found printer that is printing', () => {
    expect(showWelcome({ welcome: false, counts: { printers: 0 }, found: [open], printingNow: [{}] })).toBe(false)
  })

  it('keeps the printers page for a found printer the first run cannot add', () => {
    expect(showWelcome({ welcome: false, counts: { printers: 0 }, found: [open, { entry: { row: { action: 'ask' } } }] })).toBe(false)
  })
})
