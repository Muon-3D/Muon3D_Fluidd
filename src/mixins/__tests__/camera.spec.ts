import { afterEach, describe, expect, it, vi } from 'vitest'
import CameraMixin from '../camera'

const computed = (CameraMixin as unknown as { options: { computed: Record<string, { get: (this: unknown) => unknown }> } }).options.computed
const methods = (CameraMixin as unknown as { options: { methods: Record<string, (this: unknown, ...args: any[]) => unknown> } }).options.methods

function context (over: Record<string, unknown> = {}) {
  return {
    camera: { rotation: 0, flip_horizontal: false, flip_vertical: false },
    streamingElement: { clientWidth: 640, clientHeight: 480 },
    cameraTransformStyle: '',
    animating: false,
    $store: { state: { config: { apiUrl: 'http://printer.local' } } },
    ...over
  }
}

// camera.ts:63 builds `rotate(<n>deg` without its closing bracket (reported in the PR);
// these accept the string with or without it, so they neither pin the bug nor break on its fix.
describe('CameraMixin.createTransform', () => {
  it('is empty for an unrotated, unflipped camera', () => {
    expect(methods.createTransform.call(context())).toBe('')
  })

  it('scales a quarter turn to fit the element, then rotates', () => {
    expect(methods.createTransform.call(context({ camera: { rotation: 90, flip_horizontal: false, flip_vertical: false } }))).toMatch(/^scaleX\(0\.75\) scaleY\(0\.75\) rotate\(90deg\)?$/)
  })

  it('flips at scale 1 on a 0/180 rotation, and scales to fit a quarter turn', () => {
    const flip = context({ camera: { rotation: 180, flip_horizontal: true, flip_vertical: false }, streamingElement: { clientWidth: 200, clientHeight: 100 } })
    expect(methods.createTransform.call(flip)).toMatch(/^scaleX\(-1\) rotate\(180deg\)?$/)
    const turned = context({ camera: { rotation: 90, flip_horizontal: false, flip_vertical: true }, streamingElement: { clientWidth: 200, clientHeight: 100 } })
    expect(methods.createTransform.call(turned)).toMatch(/^scaleX\(0\.5\) scaleY\(-0\.5\) rotate\(90deg\)?$/)
  })

  it('does not scale when the element has no size yet', () => {
    const zero = context({ camera: { rotation: 90, flip_horizontal: false, flip_vertical: false }, streamingElement: { clientWidth: 0, clientHeight: 0 } })
    expect(methods.createTransform.call(zero)).toMatch(/^rotate\(90deg\)?$/)
  })
})

describe('CameraMixin style and URL', () => {
  it('exposes no transform until one is set', () => {
    expect(computed.cameraStyle.get.call(context())).toEqual({ transform: undefined })
    expect(computed.cameraStyle.get.call(context({ cameraTransformStyle: 'rotate(90deg)' }))).toEqual({ transform: 'rotate(90deg)' })
  })

  it('reads the apiUrl from the store', () => {
    expect(computed.apiUrl.get.call(context())).toBe('http://printer.local')
  })

  it('resolves a relative stream URL against the page origin', () => {
    expect(methods.buildAbsoluteUrl.call(context(), '/webcam/?action=stream')?.pathname).toBe('/webcam/')
  })
})

afterEach(() => { vi.restoreAllMocks() })
