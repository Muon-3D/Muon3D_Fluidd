import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LibraryError } from '@/services/library/api'
import { BAD_LINK_TEXT, createLibraryLinkOpener, OLD_SLICER_TEXT } from '../libraryLink'

const mocks = vi.hoisted(() => ({
  cloud: { account: { id: 'me' } as { id: string } | null },
  own: vi.fn(),
  shared: vi.fn()
}))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: mocks.cloud, accountKnown: async () => {} }))
vi.mock('@/services/library/store', () => ({ libraryClient: () => ({}) }))
vi.mock('@/services/library/sliceable', async (original) => ({ ...await original<object>(), ownSliceable: mocks.own, publicSliceable: mocks.shared }))

const file = { kind: 'file', name: 'Part.stl', bytes: new Uint8Array([1, 2, 3]), newer: null }

function page (query: Record<string, unknown>, features = ['library', 'models.open'], occupied = false) {
  const at = { query }
  const said: string[] = []
  const bridge = { connected: true, clientFeatures: features, libraryOpen: vi.fn(), modelsOpen: vi.fn(() => true) }
  const slot = { bridge: bridge as typeof bridge | null }
  const opener = createLibraryLinkOpener({ occupied: () => occupied, query: () => at.query, replaceQuery: (q) => { at.query = q }, bridge: () => slot.bridge, say: text => said.push(text) })
  return { at, said, bridge, slot, opener }
}

beforeEach(() => {
  mocks.cloud.account = { id: 'me' }
  mocks.own.mockReset().mockResolvedValue(file)
  mocks.shared.mockReset().mockResolvedValue(file)
})

describe('the Library model an address names, on /slice', () => {
  it('gives an own STL to the slicer once, and drops it from the address', async () => {
    const p = page({ library: 'item-1', version: '2', from: 'x' })
    await Promise.all([p.opener.open(), p.opener.open()])
    await p.opener.open()
    expect(p.bridge.modelsOpen).toHaveBeenCalledTimes(1)
    expect(p.bridge.modelsOpen).toHaveBeenCalledWith({ files: [{ name: 'Part.stl', bytes: expect.any(ArrayBuffer) }] })
    expect(p.at.query).toEqual({ from: 'x' })
    expect(p.said).toEqual([])
  })

  it('opens a saved project as the item it is', async () => {
    mocks.own.mockResolvedValue({ kind: 'project', item: 'item-1', version: 2 })
    const p = page({ library: 'item-1' })
    await p.opener.open()
    expect(p.bridge.libraryOpen).toHaveBeenCalledWith({ item: 'item-1', version: 2 })
    expect(p.bridge.modelsOpen).not.toHaveBeenCalled()
  })

  it('opens a public model signed out, never as an own item', async () => {
    mocks.cloud.account = null
    const p = page({ publication: 'pub-1', version: '3' })
    await p.opener.open()
    expect(mocks.shared).toHaveBeenCalledWith({ kind: 'public', id: 'pub-1', version: 3, file: null })
    expect(mocks.own).not.toHaveBeenCalled()
    expect(p.bridge.modelsOpen).toHaveBeenCalledTimes(1)
  })

  it('signed out, keeps an own item in the address and opens it after the sign-in', async () => {
    mocks.cloud.account = null
    const p = page({ library: 'item-1' })
    await p.opener.open()
    expect(p.opener.state).toEqual({ signIn: true, opening: false, confirm: false, error: '' })
    expect(p.at.query).toEqual({ library: 'item-1' })
    expect(mocks.own).not.toHaveBeenCalled()
    mocks.cloud.account = { id: 'me' }
    await p.opener.open()
    expect(p.opener.state.signIn).toBe(false)
    expect(p.bridge.modelsOpen).toHaveBeenCalledTimes(1)
    expect(p.at.query).toEqual({})
  })

  it('asks for the sign-in when the session has ended', async () => {
    mocks.own.mockRejectedValue(new LibraryError('not-signed-in', 'x', 401))
    const p = page({ library: 'item-1' })
    await p.opener.open()
    expect(p.opener.state.signIn).toBe(true)
    expect(p.at.query).toEqual({ library: 'item-1' })
  })

  it('never shows one person\'s file to the next one signed in', async () => {
    mocks.own.mockImplementationOnce(async () => { mocks.cloud.account = { id: 'other' }; return file })
      .mockRejectedValueOnce(new LibraryError('not_found', 'It isn\'t in your Library.', 404))
    const p = page({ library: 'item-1' })
    await p.opener.open()
    expect(p.bridge.modelsOpen).not.toHaveBeenCalled()
    expect(p.opener.state.error).toBe('This model is no longer available.')
  })

  it('waits for the slicer', async () => {
    const p = page({ library: 'item-1' })
    p.slot.bridge = null
    await p.opener.open()
    expect(mocks.own).not.toHaveBeenCalled()
    expect(p.at.query).toEqual({ library: 'item-1' })
  })

  it('keeps the model in the address only when the network failed', async () => {
    mocks.own.mockRejectedValue(new LibraryError('offline', 'x'))
    const p = page({ library: 'item-1' })
    await p.opener.open()
    expect(p.at.query).toEqual({ library: 'item-1' })
    expect(p.opener.state.error).toContain('can\'t be reached')
    mocks.own.mockRejectedValue(new LibraryError('not_sliceable', 'This is already sliced.'))
    await p.opener.open()
    expect(p.at.query).toEqual({})
    expect(p.opener.state.error).toBe('This is already sliced.')
  })

  it('says so for a link that can\'t be read, and for an older slicer', async () => {
    const bad = page({ library: 'a', publication: 'b' })
    await bad.opener.open()
    expect(bad.opener.state.error).toBe(BAD_LINK_TEXT)
    expect(bad.at.query).toEqual({})
    const old = page({ library: 'item-1' }, ['ui.look'])
    await old.opener.open()
    expect(old.opener.state.error).toBe(OLD_SLICER_TEXT)
    expect(old.bridge.modelsOpen).not.toHaveBeenCalled()
  })

  it('gives nothing to a page that was left, or to a link that changed meanwhile', async () => {
    let answer: (found: typeof file) => void = () => {}
    mocks.own.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
    const left = page({ library: 'item-1' })
    const first = left.opener.open()
    await vi.waitFor(() => expect(mocks.own).toHaveBeenCalledTimes(1))
    left.opener.close()
    answer(file)
    await first
    expect(left.bridge.modelsOpen).not.toHaveBeenCalled()
    const changed = page({ library: 'item-1' })
    const second = changed.opener.open()
    await vi.waitFor(() => expect(mocks.own).toHaveBeenCalledTimes(2))
    changed.opener.dismiss()
    answer(file)
    await second
    expect(changed.bridge.modelsOpen).not.toHaveBeenCalled()
  })
})

it.each([true, false])('waits for an explicit answer before a second model (open = %s)', async accept => {
  const p = page({ publication: 'a' })
  await p.opener.open()
  p.at.query = { library: 'b' }
  await p.opener.open()
  expect(p.opener.state.confirm).toBe(true)
  expect(p.bridge.modelsOpen).toHaveBeenCalledTimes(1)
  if (accept) await p.opener.accept()
  else p.opener.dismiss()
  expect(p.bridge.modelsOpen).toHaveBeenCalledTimes(accept ? 2 : 1)
  expect(p.at.query).toEqual({})
})

it('guards a plate already in use even on the first link', async () => {
  const p = page({ library: 'a' }, undefined, true)
  await p.opener.open()
  expect(p.opener.state.confirm).toBe(true)
  p.opener.dismiss()
  expect(p.bridge.modelsOpen).not.toHaveBeenCalled()
})

it('keeps a restricted publication until sign-in and retries as the viewer only after a 401', async () => {
  mocks.cloud.account = null
  mocks.shared.mockRejectedValueOnce(new LibraryError('refused', '', 401))
  const p = page({ publication: 'a', file: 'f', version: '1' })
  await p.opener.open()
  expect(p.opener.state.signIn).toBe(true)
  expect(p.at.query).toEqual({ publication: 'a', file: 'f', version: '1' })
  mocks.cloud.account = { id: 'me' }
  await p.opener.open()
  expect(mocks.shared).toHaveBeenLastCalledWith({ kind: 'public', id: 'a', file: 'f', version: 1 }, undefined, {})
  expect(p.bridge.modelsOpen).toHaveBeenCalledOnce()
})

it.each([[403, 'permission'], [404, 'no longer available'], [413, 'too large']] as const)('uses plain local text after %s', async (status, words) => {
  mocks.shared.mockRejectedValue(new LibraryError('refused', 'internal', status))
  const p = page({ publication: 'a' })
  await p.opener.open()
  expect(p.opener.state.error).toContain(words)
  expect(p.opener.state.error).not.toContain('internal')
  expect(p.opener.state.signIn).toBe(false)
  expect(p.bridge.modelsOpen).not.toHaveBeenCalled()
})
