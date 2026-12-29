import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const parked = vi.hoisted(() => ({
  built: vi.fn(async () => {}),
  canDrawWebgl: vi.fn(() => true),
  loadViewer: vi.fn(async () => ({})),
  newCanvas: vi.fn(() => document.createElement('canvas')),
  park: vi.fn(),
  prebuild: vi.fn(async () => {}),
  takeParked: vi.fn(() => null),
  viewerKey: vi.fn(() => 'auto/auto')
}))
const idle = vi.hoisted(() => ({
  afterFirstPaint: vi.fn()
}))

vi.mock('@/services/m1-3d/parked', () => parked)
vi.mock('@/services/startup/idle', () => idle)
vi.mock('@/services/m1-3d/live-sync', () => {
  const sync = {
    clips: { reducedMotion: false, words: '' },
    setMachine: vi.fn(),
    unseen: vi.fn(),
    setUsed: vi.fn(),
    setHoming: vi.fn(),
    homing: { now: 'none' },
    newPrint: vi.fn(),
    setPose: vi.fn(),
    observe: vi.fn(),
    setPath: vi.fn(),
    setFileDone: vi.fn(),
    follow: vi.fn(),
    trace: { clear: vi.fn() }
  }
  return { liveSyncFor: vi.fn(() => sync) }
})
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { activePrinterId: null } }))

const { default: M1Live } = await import('../M1Live.vue')

const mocks = {
  $t: (key: string) => key,
  $store: {
    state: {
      printer: {
        printer: {
          toolhead: { position: [0, 0, 0, 0], homed_axes: '' },
          print_stats: {},
          idle_timeout: {},
          configfile: {},
          save_variables: {}
        }
      },
      gcodePreview: { parserWorker: null },
      console: { console: [] },
      config: { apiUrl: '', uiSettings: { general: {} } },
      socket: { open: false },
      version: {}
    },
    getters: new Proxy({ 'printer/getPrintProgress': 0, 'printer/getPins': [], 'printer/getAllLeds': [], 'gcodePreview/getFile': undefined } as Record<string, unknown>, {
      // Most mixins read getters as curried functions; the few used as
      // values are filled in above, the rest need only a falsy readout.
      get: (t, key) => t[key as string] ?? (() => undefined)
    }),
    subscribeAction: vi.fn(() => () => {})
  },
  $vuetify: { theme: { dark: true }, breakpoint: {} },
  $waits: {}
}

class FakeObserver {
  static seen: Array<IntersectionObserverCallback> = []
  cb: IntersectionObserverCallback
  constructor (cb: IntersectionObserverCallback) {
    this.cb = cb
    FakeObserver.seen.push(cb)
  }

  observe () {
    this.cb([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver)
  }

  disconnect () {}
}

describe('M1Live arming (KAN-525)', () => {
  beforeEach(() => {
    FakeObserver.seen = []
    vi.stubGlobal('IntersectionObserver', FakeObserver)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('does not ask for WebGL at mount, only once afterFirstPaint has run', () => {
    const wrapper = shallowMount(M1Live, { mocks, computed: { dark: () => true } })

    // The intersect fired at mount, but the WebGL probe and the viewer build
    // wait for the app's first paint — canDrawWebgl alone was a ~750 ms long
    // task inside Overview's first frame.
    expect(parked.canDrawWebgl).not.toHaveBeenCalled()
    expect(parked.prebuild).not.toHaveBeenCalled()
    expect(idle.afterFirstPaint).toHaveBeenCalledTimes(1)

    const arm = idle.afterFirstPaint.mock.calls[0][0] as () => void
    arm()
    expect(parked.canDrawWebgl).toHaveBeenCalled()
    expect(parked.prebuild).toHaveBeenCalled()
    expect(wrapper.vm.armed).toBe(true)

    wrapper.destroy()
  })

  it('keeps the static fallback when WebGL is missing, and arms nothing', () => {
    parked.canDrawWebgl.mockReturnValueOnce(false)
    const wrapper = shallowMount(M1Live, { mocks, computed: { dark: () => true } })

    const arm = idle.afterFirstPaint.mock.calls[0][0] as () => void
    arm()
    expect(parked.prebuild).not.toHaveBeenCalled()
    expect(wrapper.vm.armed).toBe(false)

    wrapper.destroy()
  })
})

describe('M1Live when the live view stops (KAN-13957)', () => {
  type Made = { onFrame: null | (() => void), onStall: null | (() => void), onGone: null | ((forGood: boolean) => void) }
  let made: Made[] = []
  const calls = ['setActive', 'restyle', 'setShift', 'follow', 'wake', 'setPrint', 'setScreen', 'setLeds', 'setTaps', 'setArriving', 'dispose']
  const viewer = () => Object.assign(Object.fromEntries(calls.map(c => [c, vi.fn()])), { onFrame: null, onStall: null, onGone: null, onDraw: null, alive: () => true }) as unknown as Made
  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve() }

  beforeEach(() => {
    made = []
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    parked.loadViewer.mockResolvedValue({ createViewer: () => made[made.push(viewer()) - 1] })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
    vi.restoreAllMocks()
  })
  const shown = async () => {
    const wrapper = shallowMount(M1Live, { mocks, propsData: { state: 'idle' }, computed: { dark: () => true } })
    ;(idle.afterFirstPaint.mock.calls[0][0] as () => void)()
    await flush()
    expect(made).toHaveLength(1)
    made[0].onFrame!()
    await flush()
    return wrapper
  }
  const live = (w: { attributes: () => Record<string, string> }) => w.attributes()['data-live']

  it('wakes for filament used even between head reports', async () => {
    const wrapper = await shown()
    const wake = (made[0] as Made & { wake: ReturnType<typeof vi.fn> }).wake
    wake.mockClear()
    wrapper.vm.onFilamentUsed(10)
    expect(wake).toHaveBeenCalledOnce()
    wrapper.destroy()
  })

  it('shows the still picture while whoever draws is silent, and the live one with its next frame', async () => {
    const wrapper = await shown()
    expect(live(wrapper)).toBe('on')
    made[0].onStall!()
    await flush()
    expect(live(wrapper)).toBe('off')
    made[0].onFrame!()
    await flush()
    expect(live(wrapper)).toBe('on')
    wrapper.destroy()
  })

  it('starts another once it is gone; gone again within a minute, the still picture stays, whatever happens on the page', async () => {
    const wrapper = await shown()
    made[0].onGone!(false)
    await flush()
    expect(live(wrapper)).toBe('off')
    expect(made).toHaveLength(2)
    made[1].onFrame!()
    await flush()
    made[1].onGone!(false)
    await flush()
    // The tab is left and come back to, the view scrolled away and back.
    for (let i = 0; i < 3; i++) document.dispatchEvent(new Event('visibilitychange'))
    await flush()
    expect(made).toHaveLength(2)
    expect(live(wrapper)).toBe('off')
    wrapper.destroy()
  })

  it('starts no other where none could draw', async () => {
    const wrapper = await shown()
    made[0].onGone!(true)
    document.dispatchEvent(new Event('visibilitychange'))
    await flush()
    expect(made).toHaveLength(1)
    expect(live(wrapper)).toBe('off')
    wrapper.destroy()
  })

  it('says on the picture that it is as it was last seen, in words, once nothing is heard', async () => {
    const wrapper = await shown()
    const old = () => wrapper.find('[data-tid="m1-old"]')
    expect(old().text()).toBe('Not live · as last seen')
    // The still picture says nothing about the printer, so there is nothing old in it.
    made[0].onStall!()
    await flush()
    expect(old().exists()).toBe(false)
    wrapper.destroy()
  })

  it('disables the transition between the picture and canvas with animations off', () => {
    const wrapper = shallowMount(M1Live, {
      mocks,
      computed: { dark: () => true, viewerSettings: () => ({ animate: false }) }
    })
    expect(wrapper.classes()).toContain('m1-live--still')
    wrapper.destroy()
  })

  it.each(['stopped', 'offline'] as const)('labels the still picture as non-live when %s overrides a print', activity => {
    const wrapper = shallowMount(M1Live, {
      mocks,
      propsData: { state: 'printing' },
      computed: { dark: () => true, machine: () => ({ heard: true, activity }) }
    })
    expect(wrapper.vm.stillState).toBe('offline')
    expect(wrapper.get('[data-tid="m1-still-status"]').text()).toBe(activity === 'stopped' ? 'Stopped · not live' : 'Not live')
    expect(wrapper.emitted('old')?.at(-1)).toEqual([true])
    wrapper.destroy()
  })

  it('never says "Ready", nor a temperature, for a printer that has not reported', async () => {
    // The line is open, but nothing has come over it yet.
    const $store = { ...mocks.$store, state: { ...mocks.$store.state, socket: { open: true, acceptingNotifications: false } } }
    const wrapper = shallowMount(M1Live, { mocks: { ...mocks, $store }, propsData: { state: 'idle' }, computed: { dark: () => true } })
    expect((wrapper.vm as unknown as { screen: { connected: boolean, nozzleTemp: number | null } }).screen).toMatchObject({ connected: false, nozzleTemp: null, bedTemp: null })
    expect(wrapper.attributes()['data-fan-fault']).toBe('')
    wrapper.destroy()
  })
})
