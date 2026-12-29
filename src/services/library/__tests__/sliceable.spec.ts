/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { gzip, sha256Hex } from '../bytes'
import type { LibraryClient } from '../api'
import { modelFileName, ownSliceable, publicSliceable } from '../sliceable'
import { libraryLinkQuery, readLibraryLink, withoutLibraryLink } from '../slice-link'

const text = (s: string) => new TextEncoder().encode(s)
const STL = text('solid part\nendsolid part\n')

describe('the link', () => {
  it.each([
    [{}, null],
    [{ version: '2', from: 'library' }, null],
    [{ library: 'item-1' }, { kind: 'own', id: 'item-1', version: null }],
    [{ library: 'item-1', version: '3' }, { kind: 'own', id: 'item-1', version: 3 }],
    // An older page wrote an empty version for "the newest".
    [{ library: 'item-1', version: '' }, { kind: 'own', id: 'item-1', version: null }],
    [{ publication: 'pub-1', version: '3', file: 'f-1' }, { kind: 'public', id: 'pub-1', version: 3, file: 'f-1' }],
    [{ publication: 'pub-1' }, { kind: 'public', id: 'pub-1', version: null, file: null }],
    [{ library: 'item-1', publication: 'pub-1' }, 'bad'],
    [{ library: '' }, 'bad'],
    [{ library: ['a', 'b'] }, 'bad'],
    [{ library: '../v1/library' }, 'bad'],
    [{ library: 'item-1', version: '0' }, 'bad'],
    [{ library: 'item-1', version: '1.5' }, 'bad'],
    [{ publication: 'pub-1', file: 'https://elsewhere.example/a.stl' }, 'bad']
  ])('%j is read as %j', (query, link) => {
    expect(readLibraryLink(query)).toEqual(link)
  })

  it('names a public model as public and the person\'s own as their own, with nothing empty', () => {
    expect(libraryLinkQuery({ kind: 'public', id: 'p', version: 2, file: 'f' })).toEqual({ publication: 'p', version: '2', file: 'f' })
    expect(libraryLinkQuery({ kind: 'own', id: 'i', version: null, file: 'f' })).toEqual({ library: 'i' })
  })

  it('leaves the rest of the address alone', () => {
    expect(withoutLibraryLink({ library: 'a', publication: 'b', version: '1', file: 'c', from: 'x' })).toEqual({ from: 'x' })
  })
})

describe('an item of the person\'s own', () => {
  const plain = async (over: Record<string, unknown> = {}) => ({ id: 'i', kind: 'model', format: 'stl', name: 'Part.stl', state: 'ready', deleted_at: null, version: null, size_bytes: STL.length, sha256: await sha256Hex(STL), ...over })
  const client = (over: Record<string, unknown>) => ({
    versions: vi.fn(async () => ({ versions: [] })),
    contentUrl: vi.fn(async () => 'content'),
    fileUrl: vi.fn(async (_id: string, file: string) => file),
    get: vi.fn(async () => STL),
    ...over
  }) as unknown as LibraryClient
  const versioned = (files: unknown[], version = 2) => client({
    item: async () => ({ id: 'i', format: '3mf', name: 'Part', state: 'ready', deleted_at: null, version }),
    versions: async () => ({ versions: [{ number: version, state: 'ready', files }] })
  })

  it.each(['stl', 'obj', '3mf'])('gives the slicer an uploaded %s as a file', async (format) => {
    const item = await plain({ format, name: `Part.${format}` })
    expect(await ownSliceable(client({ item: async () => item }), 'i', null)).toEqual({ kind: 'file', name: `Part.${format}`, bytes: STL, newer: null })
  })

  it('opens a saved project as this item and version, so the next save is a version of it', async () => {
    expect(await ownSliceable(versioned([{ id: 'g', role: 'gcode', format: 'gcode' }, { id: 'f', role: 'project', format: '3mf', size_bytes: 42 }]), 'i', null)).toEqual({ kind: 'project', item: 'i', version: 2 })
  })

  it('gives a model kept as a version as a file too', async () => {
    const found = await ownSliceable(versioned([{ id: 'f', role: 'project', format: 'stl', encoding: 'identity', size_bytes: STL.length, sha256: await sha256Hex(STL) }]), 'i', 2)
    expect(found).toMatchObject({ kind: 'file', name: 'Part.stl' })
  })

  it.each([
    ['gcode', 'already sliced'],
    ['step', 'Open it in Design first'],
    ['m3dd', 'has no shape saved'],
    ['glb', 'opens STL, OBJ and 3MF']
  ])('says what to do with a %s instead', async (format, words) => {
    const item = await plain({ format })
    await expect(ownSliceable(client({ item: async () => item }), 'i', null)).rejects.toThrow(words)
    await expect(ownSliceable(versioned([{ id: 'f', role: 'project', format }]), 'i', null)).rejects.toThrow(words)
  })

  it('says a version is gone, and never opens another instead', async () => {
    await expect(ownSliceable(versioned([{ id: 'f', role: 'project', format: '3mf', size_bytes: 42 }]), 'i', 7)).rejects.toThrow('That version isn\'t in your Library any more')
  })

  it('refuses a damaged file, and one too large before it is fetched', async () => {
    const wrong = await plain({ sha256: 'b'.repeat(64) })
    await expect(ownSliceable(client({ item: async () => wrong }), 'i', null)).rejects.toThrow('arrived damaged')
    const large = await plain({ size_bytes: 600 * 1024 * 1024 })
    const c = client({ item: async () => large })
    await expect(ownSliceable(c, 'i', null)).rejects.toThrow('too large')
    expect(c.get).not.toHaveBeenCalled()
  })
})

describe('a public model', () => {
  let publication: Record<string, unknown>
  let served: Uint8Array
  const http = vi.fn(async (url: string, init: RequestInit) => init.method === 'GET'
    ? new Response(JSON.stringify(publication))
    : new Response(served as never))

  beforeEach(async () => {
    http.mockClear()
    served = STL
    const facts = { encoding: 'identity', size_bytes: STL.length, sha256: await sha256Hex(STL) }
    publication = { title: 'Pocket / robot', version: 3, files: [{ id: 'g', role: 'gcode', format: 'gcode' }, { id: 'm', role: 'model', format: 'stl', ...facts }, { id: 'p', role: 'project', format: '3mf', ...facts }] }
  })
  const open = (over = {}) => publicSliceable({ id: 'pub', version: 3, file: null, ...over }, http as never)

  it('is fetched with no key and no cookies', async () => {
    expect(await open()).toEqual({ kind: 'file', name: 'Pocket - robot.3mf', bytes: STL, newer: null })
    expect(http).toHaveBeenCalledTimes(2)
    for (const [, init] of http.mock.calls) {
      expect(init.credentials).toBe('omit')
      expect(JSON.stringify(init.headers ?? {})).not.toMatch(/authorization/i)
    }
  })

  it('opens the file the link names, when the slicer can', async () => {
    expect(await open({ file: 'm' })).toMatchObject({ name: 'Pocket - robot.stl' })
    expect(await open({ file: 'g' })).toMatchObject({ name: 'Pocket - robot.3mf' })
  })

  it('unpacks a compressed file after it was checked', async () => {
    served = await gzip(STL)
    publication.files = [{ id: 'm', role: 'model', format: 'stl', encoding: 'gzip', size_bytes: served.length, sha256: await sha256Hex(served) }]
    expect(await open()).toMatchObject({ bytes: STL })
  })

  it('says when the link named an older version', async () => {
    expect(await open({ version: 1 })).toMatchObject({ newer: 3 })
  })

  it('says it is not public any more, or that the Library cannot be reached', async () => {
    await expect(publicSliceable({ id: 'x', version: null, file: null }, (async () => new Response('', { status: 404 })) as never)).rejects.toThrow('isn\'t public any more')
    await expect(publicSliceable({ id: 'x', version: null, file: null }, (async () => { throw new TypeError('failed') }) as never)).rejects.toMatchObject({ code: 'offline' })
  })
})

it('makes a file name every slicer takes', () => {
  expect(modelFileName('a/b\\c:"d".STL', 'stl')).toBe('a-b-c-d-.stl')
  expect(modelFileName('', 'obj')).toBe('model.obj')
  expect(modelFileName('x'.repeat(400), 'stl').length).toBeLessThan(120)
})

describe('untrusted links and listings', () => {
  it.each([
    { library: 'a', file: '../other' },
    { library: 'a', version: ['1'] },
    { library: 'a', token: 'x' },
    { publication: 'a', key: 'x' },
    { publication: 'a', url: '//other' },
    { publication: ['a'] },
    { library: 'a', version: '9007199254740992' }
  ])('rejects %j', query => expect(readLibraryLink(query)).toBe('bad'))

  const link = { id: 'pub', version: 1, file: null }
  const listing = (file = {}, share_id = 'shared') => new Response(JSON.stringify({
    title: 'Clip',
    version: 1,
    share_id,
    files: [{ id: 'f', role: 'model', format: 'obj', size_bytes: STL.length, ...file }]
  }))

  it('uses the listed share id for the file and refuses redirects and referrers', async () => {
    const http = vi.fn().mockResolvedValueOnce(listing()).mockResolvedValueOnce(new Response(STL))
    await publicSliceable(link, http)
    expect(http.mock.calls[1][0]).toMatch(/\/v1\/shares\/shared\/files\/f$/)
    for (const [, init] of http.mock.calls) expect(init).toMatchObject({ redirect: 'error', referrerPolicy: 'no-referrer', credentials: 'omit' })
  })

  it.each([{ id: '..' }, { size_bytes: -1 }, { size_bytes: 1.1 }, { size_bytes: null }, { size_bytes: 600 * 1024 * 1024 }, { role: 'cover' }, { role: 'gcode', format: '3mf' }])('never requests a file listed as %j', async file => {
    const http = vi.fn().mockResolvedValueOnce(listing(file))
    await expect(publicSliceable(link, http)).rejects.toThrow()
    expect(http).toHaveBeenCalledTimes(1)
  })

  it('does not substitute a different file for a missing file id', async () => {
    const http = vi.fn().mockResolvedValueOnce(listing())
    await expect(publicSliceable({ ...link, file: 'gone' }, http)).rejects.toMatchObject({ status: 404 })
    expect(http).toHaveBeenCalledTimes(1)
  })

  it.each([401, 403, 404, 413])('keeps a refusal (%i) distinct from a network failure', async status => {
    const http = vi.fn().mockResolvedValueOnce(new Response(null, { status }))
    await expect(publicSliceable(link, http)).rejects.toMatchObject({ status })
  })

  it('cancels chunked data at the declared size and never buffers an unbounded response', async () => {
    const cancel = vi.fn()
    const data = new Response(new ReadableStream({ start (c) { c.enqueue(STL); c.enqueue(STL) }, cancel }))
    const buffer = vi.spyOn(data, 'arrayBuffer').mockRejectedValue(new Error('unbounded'))
    const http = vi.fn().mockResolvedValueOnce(listing()).mockResolvedValueOnce(data)
    await expect(publicSliceable(link, http)).rejects.toThrow('too large')
    expect(cancel).toHaveBeenCalledOnce()
    expect(buffer).not.toHaveBeenCalled()
  })

  it('checks a saved design version before fetching and opens only its named mesh', async () => {
    const file = { id: 'part', format: '3mf', role: 'project', size_bytes: STL.length }
    const client = {
      item: async () => ({ id: 'i', state: 'ready', name: 'Clip', version: 3, origin: 'design' }),
      versions: async () => ({ versions: [{ number: 1, state: 'ready', files: [{ role: 'cover' }, file] }] }),
      fileUrl: vi.fn(),
      get: vi.fn(async () => STL)
    }
    const open = () => ownSliceable(client as unknown as LibraryClient, 'i', 1)
    expect(await open()).toMatchObject({ name: 'Clip.3mf', bytes: STL })
    expect(client.fileUrl).toHaveBeenCalledWith('i', 'part')
    file.size_bytes = 600 * 1024 * 1024
    await expect(open()).rejects.toThrow('too large')
    expect(client.fileUrl).toHaveBeenCalledTimes(1)
  })
})

it.each([true, false])('limits authenticated and storage transfers before buffering (authenticated = %s)', async needs_auth => {
  const { createLibraryClient } = await import('../api')
  const response = new Response(STL, { headers: { 'content-length': '400' } })
  const read = vi.spyOn(response.body!, 'getReader')
  const http = vi.fn().mockResolvedValueOnce(response)
  const client = createLibraryClient({ fetch: http, assertion: { get: vi.fn().mockResolvedValue('fixture'), drop: vi.fn() } })
  await expect(client.get({ url: '/v1/files/content', method: 'GET', needs_auth, expires_at: '' }, 100)).rejects.toThrow('too large')
  expect(read).not.toHaveBeenCalled()
  expect(http.mock.calls[0][1]).toMatchObject({ redirect: 'error', referrerPolicy: 'no-referrer', credentials: 'omit' })
})

it('uses a bounded viewer request when the publication requires an account', async () => {
  const viewer = {
    publicPublication: async () => ({ title: 'Part', version: 1, share_id: 'shared', files: [{ id: 'mesh', role: 'model', format: 'stl', size_bytes: STL.length }] }),
    shareFile: vi.fn(async () => STL)
  }
  const model = await publicSliceable({ id: 'p', version: 1, file: null }, undefined, viewer as unknown as LibraryClient)
  expect(viewer.shareFile).toHaveBeenCalledWith('shared', 'mesh', undefined, STL.length)
  expect(model).toMatchObject({ name: 'Part.stl', bytes: STL })
})

it('lets the page handle input during a large model checksum without Web Crypto', async () => {
  const bytes = new Uint8Array(2 * 1024 * 1024 + 1)
  const sha256 = await sha256Hex(bytes)
  const client = {
    item: async () => ({ id: 'i', state: 'ready', name: 'Clip', format: 'stl', sha256, size_bytes: bytes.length }),
    contentUrl: vi.fn(),
    get: async () => bytes
  }
  vi.stubGlobal('crypto', {})
  let turn = false
  const timer = setTimeout(() => { turn = true }, 0)
  try {
    const result = await ownSliceable(client as unknown as LibraryClient, 'i', null)
    expect(result.kind === 'file' && result.bytes === bytes).toBe(true)
    expect(turn).toBe(true)
  } finally {
    clearTimeout(timer)
    vi.unstubAllGlobals()
  }
})
