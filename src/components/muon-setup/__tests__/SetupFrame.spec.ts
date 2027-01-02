import { comparison } from '@/components/muon-setup/comparison'
import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import Vue from 'vue'
import VueI18n from 'vue-i18n'
import SetupFrame from '../SetupFrame.vue'
import words from '@/locales/setup-parts/english'

Vue.use(VueI18n)
const i18n = new VueI18n({ locale: 'en', messages: { en: words } })

function show () {
  return mount(SetupFrame, {
    provide: { comparison },
    attachTo: document.body,
    propsData: { view: 'find' },
    i18n,
    slots: {
      title: '<span>1</span>',
      body: '<input>',
      main: '<button>2</button>',
      quiet: '<button>3</button>',
      links: '<a href="#">4</a>'
    }
  })
}
let frame: ReturnType<typeof show>
afterEach(() => frame.destroy())

it('orders close, body, main, quiet and links with native focus', () => {
  frame = show()
  const elements = Array.from(frame.element.querySelectorAll<HTMLElement>('button, input, a, [tabindex]'))
    .filter(el => el.tabIndex >= 0)
  expect(elements.map(el => el.getAttribute('aria-label') || el.textContent)).toEqual(['Close set-up', '', '2', '3', '4'])
  for (const el of elements) {
    el.focus()
    expect(document.activeElement).toBe(el)
  }
  expect(frame.find('main').attributes('aria-live')).toBe('polite')
  expect(frame.find('[role=progressbar]').attributes('aria-label')).toBe('Find')
})

it('focuses the heading even when different screens share a view', async () => {
  frame = show()
  for (const screen of ['start', 'btoff']) {
    await frame.setProps({ screen })
    await Vue.nextTick()
    expect(document.activeElement).toBe(frame.find('h1').element)
  }
})

it('leaves Return and Escape to the focused control and its dialog', async () => {
  frame = show()
  const main = vi.fn()
  frame.get('.setup-primary button').element.addEventListener('click', main)
  for (const target of ['input', 'header button', 'h1']) {
    await frame.get(target).trigger('keydown', { key: 'Enter' })
  }
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await frame.get('input').trigger('keydown', { key: 'Escape' })
  expect(main).not.toHaveBeenCalled()
  expect(frame.emitted('close')).toBeUndefined()
})

it.each([true, false])('accepts the next press after a screen or button change (new screen %s)', async screen => {
  frame = show()
  const button = () => frame.get('.setup-primary button')
  button().element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
  if (screen) await frame.setProps({ screen: 'next' })
  else button().element.textContent = 'Next'
  const next = vi.fn()
  button().element.addEventListener('click', next)
  button().element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }))
  expect(next).toHaveBeenCalledOnce()
})

it('reserves the entire movement warning and uses the frame button colours', async () => {
  frame = mount(SetupFrame, {
    propsData: { view: 'hot' },
    stubs: { SetupStage: true },
    provide: { comparison, setupWarning: () => ({ canOpen: true, keyOpen: true, open: vi.fn() }) },
    mocks: { $t: (key: string) => key }
  })
  const notice = frame.get('.setup-moving')
  Object.defineProperties(notice.element, { offsetTop: { value: 60 }, offsetHeight: { value: 308 } })
  frame.vm.measure()
  expect((frame.get('main').element as HTMLElement).style.getPropertyValue('--notice')).toBe('376px')
  expect(notice.get('button').classes()).not.toContain('lib-btn--pri')
})

it.each([true, false])('stacks the warning, characters and decisions in a single frame (light %s)', async light => {
  frame = mount(SetupFrame, {
    propsData: { view: 'code', characters: '0WZKVFJ9', light },
    stubs: { SetupStage: true },
    provide: { comparison, setupWarning: () => ({ canOpen: true, keyOpen: true, open: vi.fn() }) },
    slots: { main: '<button>Match</button>', quiet: '<button>Different</button>' },
    mocks: { $t: (key: string) => key }
  })
  await Vue.nextTick()
  expect(frame.classes()).toContain('stacked')
  expect(frame.find('setup-stage-stub').exists()).toBe(false)
  const panel = frame.get('.setup-moving + main')
  expect(panel.get('.copy .characters').text()).toBe('0WZKVFJ9')
  expect(panel.findAll('.copy + footer button')).toHaveLength(2)
  expect((panel.element as HTMLElement).style.getPropertyValue('--notice')).toBe('')
  expect(panel.attributes('data-fit')).toBeUndefined()
})

it('spells zero once for readers and renders both copies with matching delays', async () => {
  frame = mount(SetupFrame, {
    provide: { comparison },
    propsData: { view: 'code', characters: '0WZKVFJ9' },
    i18n
  })
  await vi.dynamicImportSettled()
  const group = frame.find('main [role=group]')
  expect(group.attributes('aria-label')).toBe('Characters: zero W Z K V F J 9')
  expect(group.findAll('[aria-hidden=true]')).toHaveLength(2)
  const cells = (selector: string) => frame.findAll(selector + ' .characters span').wrappers.map(cell => [cell.text(), cell.attributes('style')])
  expect(cells('main')).toHaveLength(8)
  expect(cells('.display')).toEqual(cells('main'))
})

it('measures the two rows independently of animated overflow and restores full size when space returns', async () => {
  frame = mount(SetupFrame, {
    provide: { comparison },
    propsData: { view: 'code', characters: '0WZKVFJ9' },
    stubs: { SetupStage: true },
    slots: { main: '<button>Match</button>', quiet: '<button>Different</button>' },
    i18n
  })
  await Vue.nextTick()
  const panel = frame.get('main').element as HTMLElement
  const body = frame.get('.copy').element
  const rows = frame.get('.characters').element
  let height = 520
  Object.defineProperties(body, {
    clientHeight: { get: () => height },
    scrollHeight: { get: () => height + 10 }
  })
  Object.defineProperties(rows, {
    offsetHeight: { value: 368 },
    offsetTop: { get: () => panel.dataset.fit === 'compact' ? 80 : 120 }
  })
  const measure = () => frame.vm.measure()
  measure()
  expect(panel.dataset.fit).toBeUndefined()
  // A row extending one pixel beyond the copy is clipped, even at rest.
  height = 487
  measure()
  expect(panel.dataset.fit).toBe('compact')
  height = 460
  measure()
  expect(panel.dataset.fit).toBe('compact')
  height = 260
  measure()
  expect(panel.style.getPropertyValue('--available-row')).toBe('70px')
  height = 520
  measure()
  expect(panel.style.getPropertyValue('--available-row')).toBe('')
  expect(panel.dataset.fit).toBeUndefined()
})

it('leaves the keyboard to the confirmation dialog while a send is awaiting consent', async () => {
  frame = show()
  await frame.setProps({ suspended: true })
  const main = vi.fn()
  frame.get('.setup-primary button').element.addEventListener('click', main)
  await frame.get('input').trigger('keydown', { key: 'Enter' })
  await frame.get('input').trigger('keydown', { key: 'Escape' })
  expect(main).not.toHaveBeenCalled()
  expect(frame.emitted('close')).toBeUndefined()
})

it('only indicates overflow while content remains below the visible area', async () => {
  frame = show()
  const copy = frame.get('.copy')
  const body = copy.element as HTMLElement
  const last = body.lastElementChild!
  let offset = 60
  Object.defineProperties(body, { clientHeight: { value: 100 }, scrollHeight: { value: 150 } })
  Object.defineProperties(last, { offsetHeight: { value: 40 }, offsetTop: { get: () => offset } })
  frame.vm.measure()
  expect(copy.classes()).not.toContain('more')
  offset = 110
  frame.vm.measure()
  expect(copy.classes()).toContain('more')
  body.scrollTop = 50
  await copy.trigger('scroll')
  expect(copy.classes()).not.toContain('more')
})

it('removes the stage sideways except for the knob and restores it on rotation', async () => {
  const landscape = Object.assign(new EventTarget(), { matches: true })
  vi.stubGlobal('matchMedia', () => landscape)
  try {
    frame = mount(SetupFrame, { provide: { comparison }, propsData: { view: 'pass' }, stubs: { SetupStage: true }, i18n })
    expect(frame.classes()).toContain('stacked')
    expect(frame.find('setupstage-stub').exists()).toBe(false)
    await frame.setProps({ view: 'knob' })
    expect(frame.get('setupstage-stub').attributes('beside')).toBeTruthy()
    await frame.setProps({ view: 'code', characters: '0WZKVFJ9' })
    expect(frame.find('setupstage-stub').exists()).toBe(false)
    expect(frame.get('main .characters').text()).toBe('0WZKVFJ9')
    landscape.matches = false
    landscape.dispatchEvent(new Event('change'))
    await Vue.nextTick()
    expect(frame.classes()).not.toContain('stacked')
    expect(frame.find('setupstage-stub').exists()).toBe(true)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('returns to the full warning when calibration starts on a scrolled page', async () => {
  const state = Vue.observable({ moving: false })
  frame = mount(SetupFrame, {
    propsData: { view: 'hot' },
    stubs: { SetupStage: true },
    provide: { comparison, setupWarning: () => state.moving ? { canOpen: true, keyOpen: true, open: vi.fn() } : null },
    mocks: { $t: (key: string) => key }
  })
  const shell = document.createElement('div')
  shell.className = 'setup-shell'
  shell.append(frame.element)
  shell.scrollTop = 120
  frame.element.scrollTop = 60
  state.moving = true
  await Vue.nextTick()
  await Vue.nextTick()
  expect(shell.scrollTop).toBe(0)
  expect(frame.element.scrollTop).toBe(0)
  expect(frame.get('.setup-moving p + button').exists()).toBe(true)
})

it('keeps the whole sideways field inside 150px as Safari pans and the user types', async () => {
  const viewport = Object.assign(new EventTarget(), { scale: 1, offsetTop: 30, height: 150 })
  vi.stubGlobal('visualViewport', viewport)
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: true }))
  const shell = document.createElement('div')
  shell.className = 'setup-shell'
  document.body.append(shell)
  try {
    frame = mount(SetupFrame, {
      attachTo: shell.appendChild(document.createElement('div')),
      propsData: { view: 'pass' },
      slots: { body: '<form><div class="v-input__slot"><input></div></form>' },
      i18n
    })
    await Vue.nextTick()
    const input = frame.get('input')
    const field = frame.get('.v-input__slot').element
    shell.getBoundingClientRect = () => new DOMRect(0, viewport.offsetTop, 844, 150)
    field.getBoundingClientRect = () => new DOMRect(0, 280 - shell.scrollTop, 300, 56)
    const visible = () => {
      expect(field.getBoundingClientRect().top).toBeGreaterThanOrEqual(viewport.offsetTop)
      expect(field.getBoundingClientRect().bottom).toBeLessThanOrEqual(viewport.offsetTop + 150)
    }
    ;(input.element as HTMLInputElement).focus()
    visible()
    viewport.offsetTop = 110
    viewport.dispatchEvent(new Event('scroll'))
    visible()
    shell.scrollTop = 0
    await input.trigger('input')
    visible()

    vi.useFakeTimers()
    viewport.dispatchEvent(new Event('resize'))
    // Safari's final pan happens after resize and need not send a scroll.
    shell.scrollTop = 245
    viewport.offsetTop = 80
    await vi.advanceTimersByTimeAsync(300)
    visible()
  } finally {
    vi.useRealTimers()
    shell.remove()
    vi.unstubAllGlobals()
  }
})
