import { beforeEach, describe, expect, it, vi } from 'vitest'

/** A duplicated tab copies this tab's storage while this tab goes on; a reload takes the page away first. */
const load = async () => {
  vi.resetModules()
  return (await import('../state')).setupState.local
}

beforeEach(() => sessionStorage.clear())

describe('two tabs', () => {
  it('never share a client id, also a duplicated tab', async () => {
    const first = await load()
    const copy = await load()
    expect(copy.clientId).not.toBe(first.clientId)
    expect(copy.claimed).toBe(false)
  })

  it('a reloaded page keeps its own', async () => {
    const first = await load()
    window.dispatchEvent(new Event('pagehide'))
    expect((await load()).clientId).toBe(first.clientId)
  })
})
