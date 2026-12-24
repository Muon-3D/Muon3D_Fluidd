import { afterEach, describe, expect, it } from 'vitest'
import { sliceYourselfText, addModelText, dropHeldModels, handOverModels, heldModels, holdModels, isSlicerModel, MODEL_ACCEPT, SLICER_MODEL_EXTENSIONS, type ModelsBridge, type Preparation } from '../handover'
import { ACCEPTED, OPEN_MODELS, sendPrepared } from '../prepared'
import type { ModelsOpen } from '../vendor/printer-client/bridge/protocol'
import { isModelFile } from '@/services/jobs/model'

const TEXT = 'solid bracket\nendsolid bracket\n'

/** An STL. jsdom's File has no arrayBuffer(), a browser's does: given here as a browser reads it. */
const stl = (name = 'bracket.stl') => {
  const file = new File([TEXT], name)
  Object.defineProperty(file, 'arrayBuffer', {
    configurable: true,
    value: async () => {
      // An ArrayBuffer of this page's own, as a browser gives: Node's encoder makes one of another realm.
      const bytes = new Uint8Array(new ArrayBuffer(TEXT.length))
      bytes.set(new TextEncoder().encode(TEXT))
      return bytes.buffer
    }
  })
  return file
}

/** A file of `size` bytes whose bytes must never be read: the limits are checked before reading. */
const unread = (size = 1) => {
  const file = new File(['x'], 'part.stl')
  Object.defineProperty(file, 'size', { value: size })
  Object.defineProperty(file, 'arrayBuffer', { value: () => { throw new Error('read before the limits were checked') } })
  return file
}

function bridge (features: string[], connected = true, takes = true) {
  const sent: ModelsOpen[] = []
  const b: ModelsBridge = { connected, clientFeatures: features, modelsOpen: (open) => { sent.push(open); return takes } }
  return { b, sent }
}

afterEach(() => dropHeldModels())

describe('handing models to the slicer (KAN-2191)', () => {
  it('sends the held files, name and bytes, to a slicer that lists models.open, then lets them go', async () => {
    holdModels([stl()])
    const { b, sent } = bridge(['ui.look', 'models.open'])
    expect(await handOverModels(b)).toBe('sent')
    expect(sent).toHaveLength(1)
    expect(sent[0].files[0].name).toBe('bracket.stl')
    expect(new TextDecoder().decode(sent[0].files[0].bytes)).toBe('solid bracket\nendsolid bracket\n')
    expect(heldModels()).toHaveLength(0)
    expect(await handOverModels(b)).toBe('none')
  })

  it('keeps them while no slicer is welcomed', async () => {
    holdModels([stl()])
    const { b, sent } = bridge(['models.open'], false)
    expect(await handOverModels(b)).toBe('none')
    expect(await handOverModels(null)).toBe('none')
    expect(sent).toHaveLength(0)
    expect(heldModels()).toHaveLength(1)
  })

  it('an older slicer is sent nothing: not-taken, and they are let go', async () => {
    holdModels([stl()])
    const { b, sent } = bridge(['ui.look', 'library'])
    expect(await handOverModels(b)).toBe('not-taken')
    expect(sent).toHaveLength(0)
    expect(heldModels()).toHaveLength(0)
  })

  it('files the bridge refuses are not-taken', async () => {
    holdModels([stl()])
    const { b } = bridge(['models.open'], true, false)
    expect(await handOverModels(b)).toBe('not-taken')
  })

  it('more than 16 files: nothing is held, nothing is read, and the problem is the count', () => {
    const files = Array.from({ length: 17 }, unread)
    const problem = holdModels(files)
    expect(problem).toMatch(/at most 16 models at once, and these are 17/)
    expect(heldModels()).toHaveLength(0)
    expect(holdModels(Array.from({ length: 16 }, unread))).toBeNull()
    expect(heldModels()).toHaveLength(16)
  })

  it('more than 512 MiB in all: nothing is held, nothing is read, and the problem is the size', () => {
    const big = (mib: number) => unread(mib * 1024 * 1024)
    expect(holdModels([big(300), big(300)])).toMatch(/600 MiB together; Slice takes 512 MiB/)
    expect(heldModels()).toHaveLength(0)
    expect(holdModels([big(256), big(256)])).toBeNull()
  })

  it('giving up (no slicer, or none welcomed in time) lets them go as not-taken', async () => {
    holdModels([stl()])
    expect(await handOverModels(null, true)).toBe('not-taken')
    expect(heldModels()).toHaveLength(0)
    holdModels([stl()])
    expect(await handOverModels(bridge(['models.open'], false).b, true)).toBe('not-taken')
    expect(heldModels()).toHaveLength(0)
    expect(addModelText(['a.stl', 'b.3mf'])).toBe('This slicer can\'t take a model from here yet: add a.stl, b.3mf with Add model.')
  })

  it('only what the slicer opens (its MODEL_EXTENSIONS: stl, obj, 3mf) is promised to it; STEP is not', () => {
    expect([...SLICER_MODEL_EXTENSIONS].sort()).toEqual(['3mf', 'obj', 'stl'])
    expect(MODEL_ACCEPT).toEqual(['.stl', '.obj', '.3mf'])
    for (const name of ['a.stl', 'B.STL', 'c.obj', 'd.3mf']) expect(isSlicerModel(name)).toBe(true)
    for (const name of ['e.step', 'f.stp', 'g.gcode', 'h.stl.zip']) expect(isSlicerModel(name)).toBe(false)
    // Every one is still a model (a drop of one is never uploaded to the printer).
    for (const name of ['a.stl', 'c.obj', 'd.3mf', 'e.step']) expect(isModelFile(name)).toBe(true)
  })
})

describe('handing models over to be sliced by themselves (KAN-12617)', () => {
  const PETG: Preparation = { filament: 'PETG', auto: true }

  it('sends the files with the filament and Auto to a slicer that lists models.prepare, once, and not as plain models', async () => {
    holdModels([stl()], PETG)
    const { b, sent } = bridge(['models.open', 'models.prepare'])
    const prepared: unknown[] = []
    const prepare = async (open: ModelsOpen, how: Preparation) => { prepared.push([open.files.map(f => f.name), how]); return true }
    expect(await handOverModels(b, false, prepare)).toBe('sent')
    expect(prepared).toEqual([[['bracket.stl'], PETG]])
    expect(sent).toHaveLength(0)
    expect(await handOverModels(b, false, prepare)).toBe('none')
  })

  it('an older slicer still gets the models, and the page hears that it will not slice them itself', async () => {
    holdModels([stl()], PETG)
    const { b, sent } = bridge(['models.open'])
    const prepare = async () => { throw new Error('an older slicer does not hear this') }
    expect(await handOverModels(b, false, prepare)).toBe('sent-plain')
    expect(sent[0].files[0].name).toBe('bracket.stl')
  })

  it('an older slicer and Open Slice: the person is told the chosen filament did not go with it', async () => {
    holdModels([stl()], { ...PETG, auto: false })
    const { b } = bridge(['models.open'])
    expect(await handOverModels(b, false, async () => { throw new Error('an older slicer does not hear this') })).toBe('sent-plain')
    expect(sliceYourselfText(['bracket.stl'], 'PETG', false)).toBe("bracket.stl is in Slice. This slicer can't take your filament choice yet: choose PETG there.")
  })

  it('says so when the slicer never says it has them, and does not send them a second way, which could put them on the plate twice', async () => {
    holdModels([stl()], PETG)
    const { b, sent } = bridge(['models.open', 'models.prepare'])
    expect(await handOverModels(b, false, async () => false)).toEqual({ problem: "Slice didn't answer about bracket.stl. If it isn't on the plate, add it there with Add model." })
    expect(sent).toHaveLength(0)
  })

  it('says at once which file can not be read, and sends none', async () => {
    const gone = stl()
    Object.defineProperty(gone, 'arrayBuffer', { value: async () => { throw new DOMException('gone', 'NotFoundError') } })
    for (const how of [PETG, null]) {
      holdModels([stl('case.stl'), gone], how)
      const { b, sent } = bridge(['models.open', 'models.prepare'])
      const prepare = async () => { throw new Error('nothing may be sent') }
      expect(await handOverModels(b, false, prepare)).toEqual({ problem: "bracket.stl can't be read any more. It may have been moved or changed since you chose it. Choose it again." })
      expect(sent).toHaveLength(0)
      expect(heldModels()).toHaveLength(0)
    }
  })

  it('says at once why the slicer would refuse a file, without sending it and waiting', async () => {
    const prepare = async () => { throw new Error('nothing may be sent') }
    const { b, sent } = bridge(['models.open', 'models.prepare'])
    const empty = new File([], 'empty.stl')
    Object.defineProperty(empty, 'arrayBuffer', { value: async () => new ArrayBuffer(0) })
    holdModels([empty], PETG)
    expect(await handOverModels(b, false, prepare)).toEqual({ problem: 'empty.stl is empty, so there is nothing to slice.' })
    holdModels([stl('left\\right.stl')])
    expect(await handOverModels(b, false, prepare)).toEqual({ problem: 'Slice can\'t take a file called "left\\right.stl". Rename it and choose it again.' })
    expect(sent).toHaveLength(0)
  })

  it('the next models held without a filament are plain ones: the last choice does not stay', async () => {
    holdModels([stl()], PETG)
    holdModels([stl()])
    const { b, sent } = bridge(['models.open', 'models.prepare'])
    expect(await handOverModels(b, false, async () => { throw new Error('nothing to prepare') })).toBe('sent')
    expect(sent).toHaveLength(1)
  })
})

describe("the slicer's file message (muon3d-slicer docs/deep-link.md)", () => {
  /** A frame that answers `answer` for each message it is sent. */
  function frame (answer: ((id: string) => unknown) | null, origin = 'https://slicer.test') {
    const listeners = new Set<(e: MessageEvent) => void>()
    const posts: Array<{ data: any, origin: string }> = []
    const target = {
      addEventListener: (_: string, l: any) => { listeners.add(l) },
      removeEventListener: (_: string, l: any) => { listeners.delete(l) }
    }
    const win = {
      postMessage: (data: any, to: string) => {
        posts.push({ data, origin: to })
        if (answer) queueMicrotask(() => listeners.forEach(l => l({ source: win, origin, data: answer(data.requestId) } as unknown as MessageEvent)))
      }
    }
    return { win: win as unknown as Window, target, posts, listeners }
  }
  const open: ModelsOpen = { files: [{ name: 'bracket.stl', bytes: new ArrayBuffer(4) }] }
  const send = (f: ReturnType<typeof frame>, waitMs = 50) => sendPrepared({ frame: f.win, origin: 'https://slicer.test', target: f.target, waitMs }, open, { filament: 'PETG', auto: true })

  it('names the files, the filament and Auto, to the slicer\'s own origin, and is done when the slicer says it has them', async () => {
    const f = frame(id => ({ type: ACCEPTED, version: 1, requestId: id }))
    expect(await send(f)).toBe(true)
    expect(f.posts).toHaveLength(1)
    expect(f.posts[0].origin).toBe('https://slicer.test')
    expect(f.posts[0].data).toMatchObject({ type: OPEN_MODELS, version: 1, filament: 'PETG', auto: true, files: open.files })
    expect(f.posts[0].data.requestId).toMatch(/^[a-zA-Z0-9_-]{1,64}$/)
    expect(f.listeners.size).toBe(0)
  })

  it('an answer from elsewhere, or for another request, is none', async () => {
    expect(await send(frame(id => ({ type: ACCEPTED, version: 1, requestId: id }), 'https://other.test'))).toBe(false)
    expect(await send(frame(() => ({ type: ACCEPTED, version: 1, requestId: 'another' })))).toBe(false)
    const silent = frame(null)
    expect(await send(silent, 10)).toBe(false)
    expect(silent.listeners.size).toBe(0)
  })
})
