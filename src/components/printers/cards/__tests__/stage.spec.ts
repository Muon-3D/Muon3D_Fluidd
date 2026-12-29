import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { QuietFacts } from '../quiet'
import { forgetVisit, mountStage, type Stage } from '../print-cards-stage'

const state = vi.hoisted(() => ({ facts: null as unknown, still: null as null | (() => void) }))
vi.mock('../facts', () => ({ factsOf: () => state.facts }))
vi.mock('@/services/startup/idle', () => ({ pageStill: () => new Promise<void>(resolve => { state.still = resolve }) }))

const quiet: QuietFacts = {
  listed: true, stop: false, looking: false, seen: new Map(), tiles: [], cloud: {}, now: 0, open: { connected: false, ready: false, state: '', print: '', heaters: [] }
}
const frames = new Map<number, FrameRequestCallback>()
let clock = 0
let next = 0
let seen: (ratio: number) => void = () => {}
let reduce = false
let stage: Stage | null = null
let root: HTMLElement
const host = { small: false }

const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }
function run (ms: number) {
  clock += ms
  for (const [id, frame] of [...frames]) {
    frames.delete(id)
    frame(clock)
  }
}
const playing = () => root.querySelector<HTMLElement>('.print-cards__deck')!.dataset.playing
const card = (id: string) => root.querySelector<HTMLElement>(`[data-card="${id}"]`)!
const pointer = (target: EventTarget, type: string, pointerType = 'mouse') => {
  target.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerType }))
}

/** The stage on a page that has stood still, 1,400 px wide. */
async function start (over: Partial<QuietFacts> = {}, still = true) {
  state.facts = { ...quiet, ...over }
  stage = mountStage(root, { page: () => ({}) as never, store: {} as never, light: () => false, small: () => host.small })
  seen(1)
  await settle()
  if (still) {
    state.still?.()
    await settle()
  }
}
function become (over: Partial<QuietFacts>) {
  state.facts = { ...quiet, ...over }
  stage!.sync()
}

beforeEach(() => {
  forgetVisit()
  clock = 0
  reduce = false
  host.small = false
  state.still = null
  frames.clear()
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => { frames.set(++next, frame); return next })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id) })
  vi.stubGlobal('ResizeObserver', class { observe () {} disconnect () {} })
  vi.stubGlobal('IntersectionObserver', class {
    constructor (report: (entries: unknown[]) => void) {
      seen = ratio => report([{ isIntersecting: ratio > 0, intersectionRatio: ratio }])
    }

    observe () {}
    disconnect () {}
  })
  vi.stubGlobal('matchMedia', () => ({ get matches () { return reduce } }))
  Object.defineProperty(HTMLImageElement.prototype, 'decode', { configurable: true, value: () => Promise.resolve() })
  const context = new Proxy({ globalAlpha: 1 } as Record<string | symbol, unknown>, {
    get: (of, key) => key in of ? of[key] : () => {},
    set: (of, key, value) => { of[key] = value; return true }
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const i = ['discover', 'design', 'slice', 'library'].indexOf((this as HTMLElement).dataset.card ?? '')
    const [left, top, width, height] = i >= 0 ? [i * 354, 24, 338, 132] : [0, 0, 1400, 156]
    return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top } as DOMRect
  })
  root = document.createElement('section')
  root.innerHTML = '<nav class="print-cards__deck">' + ['discover', 'design', 'slice', 'library'].map(id =>
    `<a class="print-card" data-card="${id}" href="https://example.test/${id}" target="_blank"><canvas></canvas><span class="print-card__copy">${id}</span></a>`
  ).join('') + '</nav><svg data-route></svg>'
  document.body.appendChild(root)
})

afterEach(() => {
  stage?.destroy()
  stage = null
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('when the pictures on the cards play', () => {
  it('the journey once per visit, after the page stands still; then nothing is queued', async () => {
    await start({}, false)
    expect(playing()).toBeUndefined()
    expect(frames.size).toBe(0)
    state.still!()
    await settle()
    expect(playing()).toBe('journey')
    run(16)
    run(7100)
    expect(playing()).toBeUndefined()
    expect(frames.size).toBe(0)
    stage!.sync()
    expect(frames.size).toBe(0)
    stage!.destroy()
    await start()
    expect(playing()).toBeUndefined()
  })

  it('a card\'s own scene on pointing, touch and keyboard focus, and it ends when the hand leaves', async () => {
    await start()
    run(7100)
    pointer(card('slice'), 'pointerenter')
    expect(playing()).toBe('slice')
    pointer(card('slice'), 'pointerleave')
    expect(playing()).toBeUndefined()
    pointer(card('design'), 'pointerdown', 'touch')
    expect(playing()).toBe('design')
    pointer(card('design'), 'pointercancel', 'touch')
    expect(playing()).toBeUndefined()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    card('library').dispatchEvent(new Event('focus'))
    expect(playing()).toBe('library')
    expect(frames.size).toBe(1)
    card('library').dispatchEvent(new Event('blur'))
    expect(frames.size).toBe(0)
  })

  it.each([
    ['a printer prints', { tiles: [{ key: 'a', state: 'printing', entry: {} }] }],
    ['a stop is pressed', { stop: true }],
    ['the printers are not known', { listed: false }]
  ])('never while %s: nothing plays, nothing is queued, the line is shown', async (_, over) => {
    await start(over as never)
    pointer(card('slice'), 'pointerenter')
    pointer(card('design'), 'pointerdown', 'touch')
    expect(playing()).toBeUndefined()
    expect(frames.size).toBe(0)
    expect(root.hasAttribute('data-still')).toBe(true)
  })

  it('stops at once when a printer starts to print or a stop is pressed', async () => {
    await start()
    run(16)
    expect(playing()).toBe('journey')
    become({ stop: true })
    expect(playing()).toBeUndefined()
    expect(frames.size).toBe(0)
  })

  it('waits for the printers to be known, unless the person has begun to do something', async () => {
    await start({ listed: false })
    become({})
    expect(playing()).toBe('journey')
    stage!.destroy()
    forgetVisit()
    await start({ listed: false })
    pointer(document.body, 'pointerdown')
    become({})
    expect(playing()).toBeUndefined()
  })

  it('a printer that is printing when the page stands still: no journey this visit', async () => {
    await start({ tiles: [{ key: 'a', state: 'printing', entry: {} }] as never })
    become({})
    expect(playing()).toBeUndefined()
  })

  it.each([
    ['a press elsewhere on the page', () => pointer(document.body, 'pointerdown')],
    ['Escape', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
    ['the wheel', () => document.dispatchEvent(new Event('wheel', { bubbles: true }))],
    ['the deck leaving the screen', () => seen(0.4)],
    ['the tab being hidden', () => {
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
      document.dispatchEvent(new Event('visibilitychange'))
    }]
  ])('%s ends it', async (_, act) => {
    await start()
    run(16)
    act()
    expect(playing()).toBeUndefined()
    // At most the one frame that paints the pictures at rest.
    run(16)
    expect(frames.size).toBe(0)
  })

  it('a press elsewhere is not kept waiting: the pictures are painted at rest a frame later', async () => {
    await start()
    run(16)
    for (let i = 0; i < 40; i++) run(50)
    expect(playing()).toBeDefined()
    const paint = vi.fn()
    const context = root.querySelector('canvas')!.getContext('2d') as unknown as Record<string, unknown>
    for (const stroke of ['setTransform', 'clearRect', 'drawImage', 'fill', 'stroke']) context[stroke] = paint
    pointer(document.body, 'pointerdown')
    expect(playing()).toBeUndefined()
    expect(paint).not.toHaveBeenCalled()
    run(16)
    expect(paint).toHaveBeenCalled()
  })

  it.each(['role="menu"', 'role="dialog"', 'class="v-dialog__content--active"'])('never over an open %s, and one that opens ends it', async attribute => {
    await start()
    run(16)
    document.body.insertAdjacentHTML('beforeend', `<div ${attribute} id="over">x</div>`)
    vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
      return (this.id === 'over' ? [{}] : []) as never
    })
    await settle()
    await new Promise(resolve => setTimeout(resolve, 0))
    run(16)
    expect(playing()).toBeUndefined()
    pointer(card('slice'), 'pointerenter')
    expect(playing()).toBeUndefined()
    expect(frames.size).toBe(0)
  })

  it('reduced motion: the still picture with its line, and no frame at all', async () => {
    reduce = true
    await start()
    pointer(card('slice'), 'pointerenter')
    expect(frames.size).toBe(0)
    expect(root.hasAttribute('data-still')).toBe(true)
    expect(root.querySelector('[data-route] path')).toBeTruthy()
  })

  it('shrunk: nothing plays', async () => {
    host.small = true
    await start()
    pointer(card('slice'), 'pointerenter')
    expect(playing()).toBeUndefined()
    expect(frames.size).toBe(0)
  })

  it('a middle click on a card is left to the browser', async () => {
    await start()
    const click = new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true })
    card('discover').dispatchEvent(click)
    const press = new MouseEvent('click', { bubbles: true, cancelable: true })
    let prevented = true
    document.addEventListener('click', e => { prevented = e.defaultPrevented; e.preventDefault() }, { once: true })
    card('discover').dispatchEvent(press)
    expect(click.defaultPrevented).toBe(false)
    expect(prevented).toBe(false)
  })
})
