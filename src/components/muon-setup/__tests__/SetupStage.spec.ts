import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import SetupStage from '../SetupStage.vue'

const play = vi.fn()
const pause = vi.fn()
const show = (view = 'find') => mount(SetupStage, { propsData: { view }, mocks: { $t: String } })
let stage: ReturnType<typeof show>

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play.mockResolvedValue(undefined))
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(pause)
})
afterEach(() => {
  stage.destroy()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function go (view: string) {
  await stage.setProps({ view })
  await vi.advanceTimersByTimeAsync(0)
}

describe('set-up stage', () => {
  it('starts with just the current picture and the next muted film', () => {
    stage = show()
    expect(stage.attributes('aria-hidden')).toBe('true')
    expect(stage.findAll('img')).toHaveLength(1)
    expect(stage.findAll('video')).toHaveLength(1)
    expect(stage.find('img.destination').attributes('src')).toMatch(/find\.avif$/)
    expect(stage.find('video').attributes('poster')).toEqual(stage.find('img.destination').attributes('src'))
    expect(stage.find('video').attributes('src')).toMatch(/find-search\.mp4$/)
    expect(play).not.toHaveBeenCalled()
  })

  it('shows the destination immediately when refused', async () => {
    play.mockRejectedValueOnce(new Error())
    stage = show()
    await go('search')
    expect(stage.find('img.destination').classes()).not.toContain('concealed')
    expect(stage.find('img.destination').attributes('src')).toMatch(/search\.avif$/)
    expect(stage.find('video').attributes('src')).toMatch(/search-found\.mp4$/)
  })

  it.each(['pending', 'stalled'])('abandons a %s film by 900ms', async kind => {
    if (kind === 'pending') play.mockReturnValueOnce(new Promise(() => {}))
    stage = show()
    await go('search')
    await vi.advanceTimersByTimeAsync(899)
    expect(stage.find('img.destination').classes()).toContain('concealed')
    await vi.advanceTimersByTimeAsync(1)
    expect(stage.find('img.destination').classes()).not.toContain('concealed')
    expect(pause).toHaveBeenCalled()
  })

  it('interrupts travel and ignores the old play rejection', async () => {
    let fail!: () => void
    play.mockReturnValueOnce(new Promise((resolve, reject) => { fail = reject }))
    stage = show()
    await go('search')
    await go('found')
    fail()
    await Vue.nextTick()
    expect(pause).toHaveBeenCalled()
    expect(stage.find('video').attributes('src')).toMatch(/search-found\.mp4$/)
    expect(stage.find('img.destination').classes()).toContain('concealed')
    await stage.get('video.camera').trigger('ended')
    expect(stage.find('img.destination').classes()).not.toContain('concealed')
    expect(stage.find('img.destination').attributes('src')).toMatch(/found\.avif$/)
  })

  it('moves the display with playback and wakes it during the finish', async () => {
    stage = show('account')
    await go('ready')
    const display = stage.find('.display').element as HTMLElement
    expect(display.style.opacity).toBe('0')
    const start = display.style.transform
    const video = stage.find('video').element as HTMLVideoElement
    video.currentTime = 3.05
    await vi.advanceTimersByTimeAsync(30)
    expect(display.style.transform).not.toBe(start)
    expect(Number(display.style.opacity)).toBeCloseTo(0.5)
    await stage.get('video.camera').trigger('ended')
    expect(display.style.opacity).toBe('1')
    expect(stage.element.contains(video)).toBe(true)
    await vi.advanceTimersByTimeAsync(250)
    expect(stage.find('video').exists()).toBe(false)
  })

  it('waits for the camera before tracing the ring, and retracts it for the region', async () => {
    stage = show('pass')
    await stage.setProps({ view: 'join', line: 0.74 })
    await vi.advanceTimersByTimeAsync(0)
    const line = () => (stage.find('.ring path:last-child').element as SVGElement).style.strokeDashoffset
    expect(stage.find('.ring').classes()).toContain('concealed')
    expect(line()).toBe('100')
    await stage.get('video.camera').trigger('ended')
    expect(line()).toBe('26')
    await stage.setProps({ view: 'joined', line: 1 })
    await vi.advanceTimersByTimeAsync(0)
    await stage.get('video.camera').trigger('ended')
    expect(line()).toBe('0')
    await stage.setProps({ view: 'region', line: 0 })
    await vi.advanceTimersByTimeAsync(900)
    expect(line()).toBe('100')
  })

  it('repeats the waves only while searching', async () => {
    stage = show('search')
    await stage.setProps({ waves: true })
    await vi.advanceTimersByTimeAsync(3300)
    expect(play).toHaveBeenCalledTimes(2)
    await stage.setProps({ waves: false })
    await vi.advanceTimersByTimeAsync(3300)
    expect(play).toHaveBeenCalledTimes(2)
    expect(stage.find('.wave').exists()).toBe(false)
  })

  it('omits video, waves and dissolves for reduced motion', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    stage = show()
    await stage.setProps({ waves: true })
    await go('search')
    await go('find')
    expect(stage.find('video').exists()).toBe(false)
    expect(stage.find('.dissolve').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(250)
    expect(stage.findAll('img')).toHaveLength(1)
    expect(play).not.toHaveBeenCalled()
  })

  it.each(['find', 'many'])('dissolves from search to %s without playing backwards', async view => {
    stage = show('search')
    await go(view)
    expect(stage.get('.destination').classes()).toContain('dissolve')
    expect(stage.get('img:not(.destination)').attributes('src')).toMatch(/search\.avif$/)
    await vi.advanceTimersByTimeAsync(1150)
    expect(stage.findAll('img')).toHaveLength(1)
    expect(play).not.toHaveBeenCalled()
  })
})

it.each([
  ['join', 'joined', 'ended'],
  ['join', 'joined', 'press'],
  ['joined', 'name', 'ended'],
  ['joined', 'name', 'press']
])('keeps a visible printer from %s to %s through decode, overlap and cleanup on %s', async (from, to, end) => {
  stage = show(from)
  const first = stage.get('img').element
  const video = stage.get('video').element
  const samples: number[] = []
  const sample = () => {
    const visible = stage.element.querySelectorAll('.picture > :is(img, video):not(.concealed)')
    samples.push(visible.length)
  }
  const changes = new MutationObserver(sample)
  changes.observe(stage.element, { childList: true, attributes: true, subtree: true })
  await go(to)
  const camera = stage.get('.camera')
  expect(camera.element).toBe(video)
  const still = stage.get('img.destination')
  let release!: () => void
  const decode = vi.fn(() => new Promise<void>(resolve => { release = resolve }))
  Object.defineProperty(still.element, 'decode', { value: decode })
  if (end === 'ended') await camera.trigger('ended')
  else stage.vm.skip()
  expect(pause).toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1600)
  expect(decode).toHaveBeenCalledOnce()
  expect(camera.classes()).not.toContain('concealed')
  release()
  await vi.advanceTimersByTimeAsync(200)
  expect(still.classes()).not.toContain('concealed')
  expect(still.classes()).not.toContain('dissolve')
  expect(camera.classes()).not.toContain('concealed')
  expect(video.previousElementSibling).toBe(first)
  expect(video.nextElementSibling).toBe(still.element)
  expect(stage.element.contains(video)).toBe(true)
  await vi.advanceTimersByTimeAsync(40)
  expect(stage.element.contains(video)).toBe(false)
  expect(stage.get('img').element).toBe(still.element)
  expect(stage.get('.preload').attributes('src')).toContain(to === 'joined' ? 'joined-name.mp4' : 'name-account.mp4')
  changes.disconnect()
  expect(samples.length).toBeGreaterThan(2)
  expect(Math.min(...samples)).toBeGreaterThan(0)
})

it('ignores a late decode after another film starts', async () => {
  stage = show('joined')
  await go('name')
  let release!: () => void
  const slow = new Promise<void>(resolve => { release = resolve })
  Object.defineProperty(stage.get('img.destination').element, 'decode', { value: () => slow })
  const old = stage.get('.camera').element
  stage.vm.skip()
  await go('account')
  expect(stage.element.contains(old)).toBe(true)
  expect(old.classList.contains('concealed')).toBe(false)
  expect(old.nextElementSibling).toBe(stage.get('.camera').element)
  release()
  await vi.advanceTimersByTimeAsync(50)
  expect(stage.get('.camera').attributes('src')).toMatch(/name-account\.mp4$/)
  expect(stage.get('.camera').classes()).not.toContain('concealed')
  expect(stage.get('img.destination').classes()).toContain('concealed')
})

it('can still settle if the browser rejects decode', async () => {
  stage = show('name')
  await go('account')
  Object.defineProperty(stage.get('img.destination').element, 'decode', { value: () => Promise.reject(new Error()) })
  await stage.get('.camera').trigger('ended')
  await Vue.nextTick()
  expect(stage.get('.camera').classes()).not.toContain('concealed')
  expect(stage.get('img.destination').classes()).toContain('concealed')
  await stage.get('img.destination').trigger('load')
  expect(stage.get('img.destination').classes()).not.toContain('concealed')
})

it('never requests the joining film from a zero-size key picture', async () => {
  stage = show('pass')
  expect(stage.find('video').exists()).toBe(false)
  await stage.setData({ width: 390, height: 300 })
  await stage.setProps({ panel: 280 })
  expect(stage.vm.box.size).toBe(0)
  await stage.setProps({ view: 'join', panel: 125 })
  await Vue.nextTick()
  expect(stage.vm.box.size).toBeGreaterThan(0)
  expect(stage.get('video').attributes('src')).toMatch(/join-joined\.mp4$/)
  expect(play).not.toHaveBeenCalled()
})

it('uses only the six still cameras without video on the printer', async () => {
  vi.stubEnv('PRINTER_ZIP', '1')
  stage = show()
  const cameras = {
    find: ['find', 'found', 'none', 'name', 'dark'],
    search: ['search', 'many'],
    knob: ['knob', 'hot', 'pass'],
    join: ['join', 'wifi', 'region', 'joined', 'account'],
    code: ['code'],
    ready: ['ready']
  }
  for (const [camera, views] of Object.entries(cameras)) {
    for (const view of views) {
      await stage.setProps({ view, waves: true })
      expect(stage.get('img.destination').attributes('src')).toBe('/src/assets/setup/lite-' + camera + '.avif')
      expect(stage.find('video').exists()).toBe(false)
    }
  }
})
