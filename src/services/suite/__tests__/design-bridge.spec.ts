import { expect, it, vi } from 'vitest'
import { PART_LIMIT, TOO_LARGE, readDesignMessage, toDesign } from '../design-bridge'

const origin = 'https://design.muon3d.com'
const source = {}
const part = '2f1a9c3e-1111-4222-8333-123456789abc'
const read = (data: unknown, over: object = {}) => readDesignMessage({ source, origin, data, ...over } as never, source as never)
const message = { type: 'muon3d.design.part', v: 1, part, name: 'Box.3mf', bytes: new ArrayBuffer(3) }

it('reads Design only from its exact origin and frame, in version 1', () => {
  expect(read(message)).toEqual({ type: 'part', part, name: 'Box.3mf', bytes: message.bytes })
  expect(read(message, { origin: origin + '.invalid' })).toBeNull()
  expect(read(message, { source: {} })).toBeNull()
  expect(readDesignMessage({ source: null, origin, data: message } as never, null)).toBeNull()
  for (const bad of [null, 'muon3d.design.part', { ...message, v: 2 }, { ...message, part: '../x' }, { ...message, bytes: 'abc' },
    { ...message, bytes: new ArrayBuffer(0) }, { ...message, name: 'a/b.3mf' }, { ...message, name: 'a.gcode' }, { ...message, name: '' }]) {
    expect(read(bad)).toBeNull()
  }
})

it('refuses a part over the limit with a sentence, not silently', () => {
  const big = { byteLength: PART_LIMIT + 1 }
  Object.setPrototypeOf(big, ArrayBuffer.prototype)
  expect(read({ ...message, bytes: big })).toEqual({ type: 'refused', message: TOO_LARGE })
})

it('reads whether the design is saved and which it is', () => {
  expect(read({ type: 'muon3d.design.state', v: 1, unsaved: true, part })).toEqual({ type: 'state', unsaved: true, part })
  expect(read({ type: 'muon3d.design.state', v: 1, unsaved: false, part: null })).toEqual({ type: 'state', unsaved: false, part: null })
  expect(read({ type: 'muon3d.design.state', v: 1, unsaved: 'yes', part })).toBeNull()
})

it('writes to Design\'s origin alone', () => {
  const frame = { postMessage: vi.fn() }
  toDesign(frame as never, 'theme', { theme: 'dark' })
  expect(frame.postMessage.mock.calls).toEqual([[{ type: 'muon3d.control.theme', v: 1, theme: 'dark' }, origin]])
})
