import { afterEach, describe, expect, it, vi } from 'vitest'
import { libraryClient, loadSource, setLibraryClient } from '../store'
import { declareFiles, saveToLibrary } from '../save'

const original = libraryClient()
afterEach(() => setLibraryClient(original))

const file = (id: string, role: string, format: string) => ({ id, role, format })

function fake (item: Record<string, unknown>, versions: unknown[] = []) {
  const openById = vi.fn(async () => ({ item: { name: 'Bracket', format: item.format }, bytes: new Uint8Array([1]) }))
  setLibraryClient({ owner: { client: { item: async () => item, versions: async () => versions, openById }, run: (work: () => unknown) => work() } } as any)
  return openById
}

describe('the editable file of a version', () => {
  const versions = [
    { number: 2, state: 'ready', files: [file('geometry', 'project', '3mf'), file('design', 'cad-source', 'm3dd')] },
    { number: 1, state: 'ready', files: [file('step', 'project', 'step')] },
    { number: 3, state: 'ready', files: [file('mesh', 'project', '3mf')] }
  ]

  it('is the design file when the version has one, else geometry the app reads, pinned to that version', async () => {
    const open = fake({ versioned: true, version: 2 }, versions)
    expect(await loadSource('item', null, ['m3dd', 'step'])).toMatchObject({ version: 2, format: 'm3dd' })
    expect(open).toHaveBeenLastCalledWith('item', expect.objectContaining({ version: 2, file: 'design' }))
    expect(await loadSource('item', 1, ['m3dd', 'step'])).toMatchObject({ version: 1, format: 'step' })
  })

  it('says so for a mesh-only version or a version that is gone, and downloads nothing', async () => {
    const open = fake({ versioned: true, version: 3 }, versions)
    await expect(loadSource('item', null, ['m3dd', 'step'])).rejects.toMatchObject({ code: 'file_missing' })
    await expect(loadSource('item', 9, ['m3dd', 'step'])).rejects.toMatchObject({ code: 'version_missing', status: 404 })
    expect(open).not.toHaveBeenCalled()
  })

  it('opens an upload without versions only in a format asked for', async () => {
    fake({ versioned: false, version: null, format: 'm3dd' })
    expect(await loadSource('item', null, ['m3dd'])).toMatchObject({ version: null, format: 'm3dd' })
    fake({ versioned: false, version: null, format: 'stl' })
    await expect(loadSource('item', null, ['m3dd'])).rejects.toMatchObject({ code: 'file_missing' })
  })

  it('a save with a design file declares it as the version\'s CAD source', async () => {
    const request = { item: 'item', name: 'Bracket', origin: 'save' as const, consent: null, project: new ArrayBuffer(3), outputs: [], thumbnail: null, summary: {} }
    const { body } = await declareFiles({ ...request, source: { format: 'm3dd', bytes: new TextEncoder().encode('{}').buffer } })
    expect(body.files.map(f => [f.role, f.format, f.encoding])).toEqual([['project', '3mf', 'identity'], ['cad-source', 'm3dd', 'identity']])
    await expect(declareFiles({ ...request, source: { format: 'step', bytes: new ArrayBuffer(1) } })).rejects.toMatchObject({ code: 'unsupported_format' })
  })
})

describe('a slicer save over an item with an editable design', () => {
  it.each(['save', 'autosave'] as const)('(%s) makes a new item from it and adds it no version', async (origin) => {
    const saveProject = vi.fn(async (input: any) => ({ item: { id: input.item ?? 'new' }, version: { number: 1 } }))
    let cad: string | null = 'design'
    const client = {
      item: vi.fn(async () => ({ id: 'item', cad_source_file_id: cad })),
      owner: { client: { saveProject }, run: (work: () => unknown) => work(), scope: () => undefined }
    } as any
    const request = { item: 'item', name: 'Bracket', origin, consent: null, project: new ArrayBuffer(3), outputs: [], thumbnail: null, summary: {} }
    await saveToLibrary(client, request)
    expect(saveProject.mock.calls[0][0]).toMatchObject({ item: undefined, sourceItem: 'item' })
    // Design's own save carries the file and stays a version; an item without a design is versioned as before.
    await saveToLibrary(client, { ...request, source: { format: 'm3dd', bytes: new ArrayBuffer(2) } })
    expect(saveProject.mock.calls[1][0]).toMatchObject({ item: 'item' })
    cad = null
    await saveToLibrary(client, request)
    expect(saveProject.mock.calls[2][0]).toMatchObject({ item: 'item', sourceItem: undefined })
  })
})
