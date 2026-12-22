import { describe, expect, it } from 'vitest'
import Printers from '@/views/Printers.vue'
import { activePrintTile } from '@/__tests__/printers-authority-fixture'
import type { PrinterTile } from '@/services/printers-page/model'

type Options = {
  computed: { detailsTile: { get: (this: unknown) => PrinterTile | null, set: (this: unknown, tile: PrinterTile | null) => void } }
  watch: Record<string, unknown>
  methods: Record<string, (this: unknown, arg?: unknown, id?: string) => void>
}
const options = (Printers as unknown as { options: Options }).options

const tile = activePrintTile('printing', 'operator')
const pageOf = (tiles: PrinterTile[]) => ({ groups: [{ id: 'g', tiles }], offline: [], other: [], found: [] })
const ctx = (tiles: PrinterTile[]) => {
  const c: Record<string, unknown> = { detailsKey: null, page: pageOf(tiles) }
  Object.defineProperty(c, 'detailsTile', {
    get: () => options.computed.detailsTile.get.call(c),
    set: (t: PrinterTile | null) => options.computed.detailsTile.set.call(c, t)
  })
  return c as { detailsKey: string | null, detailsTile: PrinterTile | null, page: ReturnType<typeof pageOf> }
}

describe('Printers details dialog', () => {
  it('reads the live tile, not a copy taken when it opened', () => {
    const c = ctx([tile])
    c.detailsTile = tile
    const newer = { ...tile, detail: 'newer' } as PrinterTile
    c.page = pageOf([newer])
    expect(c.detailsTile).toBe(newer)
  })

  it('closes when the printer leaves the page (sign-out, unlink)', () => {
    const c = ctx([tile])
    c.detailsTile = tile
    c.page = pageOf([])
    expect(c.detailsTile).toBeNull()
  })

  it('does not reopen by itself when the same printer returns to the page', () => {
    const c = ctx([tile])
    c.detailsTile = tile
    c.page = pageOf([])
    expect(c.detailsTile).toBeNull()
    const watcher = [options.watch.detailsTile].flat()[0] as { handler: string }
    options.methods[watcher.handler].call(c, null)
    c.page = pageOf([tile])
    expect(c.detailsTile).toBeNull()
  })

  it('forgets the printer when the account changes, so it does not return for the next account', () => {
    const c = ctx([tile])
    c.detailsTile = tile
    // The watcher names a method; run what it names.
    const watcher = [options.watch['account.id']].flat()[0] as { handler: string }
    expect(watcher.handler).toBe('closeDetailsOnAccountChange')
    options.methods[watcher.handler].call(c)
    c.page = pageOf([tile])
    expect(c.detailsTile).toBeNull()
  })

  it('opens from a list or offline row, for a printer that is offline', async () => {
    const offline = { ...tile, state: 'offline' } as PrinterTile
    const c = ctx([])
    c.page = { ...pageOf([]), offline: [offline] } as unknown as ReturnType<typeof pageOf>
    await options.methods.onTileAction.call(c, offline.entry, 'details')
    expect(c.detailsTile).toBe(offline)
  })
})
