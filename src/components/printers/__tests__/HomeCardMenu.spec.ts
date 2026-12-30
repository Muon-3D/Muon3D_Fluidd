import { noteStopPressed } from '@/services/print-start/interrupt'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cloudApi, CloudError } from '@/services/muon-cloud/api'
import i18n from '@/plugins/i18n'
import type { HomeCardMenuContext } from '../home-card-menu'
import HomeCardMenu from '../HomeCardMenu.vue'
import RenamePrinterDialog from '../RenamePrinterDialog.vue'

let fixture: HTMLDivElement
let opener: HTMLButtonElement

beforeEach(() => {
  fixture = document.createElement('div')
  opener = document.createElement('button')
  fixture.append(opener, document.createElement('div'))
  document.body.append(fixture)
  opener.focus()
})

afterEach(() => {
  vi.restoreAllMocks()
  fixture.remove()
})

const item = (id: string) => `[data-tid="card-menu-${id}"]`

function mountMenu (state = 'printing', value = true, signedIn = true, extra: Partial<HomeCardMenuContext> = {}) {
  return mount(HomeCardMenu, {
    i18n,
    attachTo: fixture.lastElementChild as HTMLElement,
    propsData: {
      name: 'Studio M1',
      value,
      opener,
      context: { kind: 'own', state, signedIn, ...extra },
      facts: { signedIn, linkedMine: true, bluetoothSupported: true, bleScan: { state: 'idle' }, sessionMode: 'auto', defaultMode: 'auto' }
    }
  })
}

describe('HomeCardMenu for a cloud entry without operator or owner role (KAN-9761, KAN-9770)', () => {
  it.each(['printing', 'paused'] as const)('renders no Pause or Resume item while %s', async state => {
    const wrapper = mount(HomeCardMenu, {
      i18n,
      attachTo: fixture.lastElementChild as HTMLElement,
      propsData: { name: 'Studio M1', value: true, opener, context: { kind: 'shared', state, signedIn: true, controlBlocked: true } }
    })
    try {
      await wrapper.vm.$nextTick()
      expect(wrapper.find(item('pause')).exists()).toBe(false)
      expect(wrapper.find(item('resume')).exists()).toBe(false)
      expect(wrapper.find(item('move')).exists()).toBe(true)
    } finally {
      wrapper.destroy()
    }
  })
})

describe('HomeCardMenu', () => {
  it('releases the pinned menu after a stop elsewhere', async () => {
    const wrapper = mountMenu()
    noteStopPressed()
    expect(wrapper.emitted('input')).toBeUndefined()
    await Promise.resolve()
    expect(wrapper.emitted('input')).toEqual([[false]])
    wrapper.destroy()
  })

  it('menu keyboard', async () => {
    const wrapper = mountMenu()
    try {
      const menu = wrapper.get('[role="menu"]')
      await wrapper.vm.$nextTick()
      expect(menu.attributes('aria-label')).toBe('Studio M1 actions')
      expect(document.activeElement).toBe(wrapper.get(item('open')).element)
      await menu.trigger('keydown', { key: 'ArrowUp' })
      expect(document.activeElement).toBe(wrapper.get(item('estop')).element)
      await menu.trigger('keydown', { key: 'ArrowDown' })
      expect(document.activeElement).toBe(wrapper.get(item('open')).element)
      await menu.trigger('keydown', { key: 'End' })
      expect(document.activeElement).toBe(wrapper.get(item('remove')).element)
      await menu.trigger('keydown', { key: 'Home' })
      expect(document.activeElement).toBe(wrapper.get(item('estop')).element)
      await menu.trigger('keydown', { key: 'Escape' })
      expect(wrapper.emitted('input')).toEqual([[false]])
      expect(document.activeElement).toBe(opener)
    } finally {
      wrapper.destroy()
    }
  })

  it('opens from the trigger and lets Tab continue from the opener', async () => {
    const wrapper = mountMenu('printing', false)
    try {
      opener.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }))
      expect(wrapper.emitted('input')).toEqual([[true]])
      await wrapper.setProps({ value: true })
      expect(document.activeElement).toBe(wrapper.get(item('remove')).element)
      const tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true })
      wrapper.get('[role="menu"]').element.dispatchEvent(tab)
      expect(tab.defaultPrevented).toBe(false)
      expect(wrapper.emitted('input')).toEqual([[true], [false]])
      expect(document.activeElement).toBe(opener)
    } finally {
      wrapper.destroy()
    }
  })

  it.each([['printing', 'p', 'pause'], ['paused', 'P', 'resume'], ['idle', 'F2', 'rename'], ['idle', 'Enter', 'open']])(
    'accelerators for %s: %s emits %s',
    async (state, key, action) => {
      const wrapper = mountMenu(state)
      try {
        await wrapper.vm.$nextTick()
        await wrapper.get('[role="menu"]').trigger('keydown', { key })
        expect(wrapper.emitted(action)).toEqual([[]])
      } finally {
        wrapper.destroy()
      }
    }
  )

  it('uses a non-shortcut letter to focus a matching row without activating it', async () => {
    const wrapper = mountMenu()
    try {
      await wrapper.vm.$nextTick()
      await wrapper.get(item('open')).trigger('keydown', { key: 'd' })
      expect(document.activeElement).toBe(wrapper.get(item('details')).element)
      expect(wrapper.emitted()).toEqual({})
    } finally {
      wrapper.destroy()
    }
  })

  it('uses S to emit only Start when Start a print is enabled, even with Share focused', async () => {
    const wrapper = mountMenu('idle')
    try {
      await wrapper.vm.$nextTick()
      const share = wrapper.get(item('share'))
      const shareButton = share.element as HTMLButtonElement
      shareButton.focus()
      await share.trigger('keydown', { key: 'S' })
      expect(wrapper.emitted()).toEqual({ input: [[false]], start: [[]] })
    } finally {
      wrapper.destroy()
    }
  })

  it.each([
    ['printing', 'stop'],
    ['offline', 'start']
  ])('uses S for type-ahead on a %s printer without an enabled S shortcut', async (state, target) => {
    const wrapper = mountMenu(state)
    try {
      await wrapper.vm.$nextTick()
      await wrapper.get(item('open')).trigger('keydown', { key: 's' })
      expect(document.activeElement).toBe(wrapper.get(item(target)).element)
      expect(wrapper.emitted()).toEqual({})
    } finally {
      wrapper.destroy()
    }
  })

  it('uses Enter to activate the focused row after moving off Open', async () => {
    const wrapper = mountMenu()
    try {
      await wrapper.vm.$nextTick()
      await wrapper.get(item('open')).trigger('keydown', { key: 'ArrowDown' })
      const pause = wrapper.get(item('pause'))
      expect(document.activeElement).toBe(pause.element)
      await pause.trigger('keydown', { key: 'Enter' })
      expect(wrapper.emitted()).toEqual({ input: [[false]], pause: [[]] })
    } finally {
      wrapper.destroy()
    }
  })

  it('exposes disabled rows to keyboard focus without activating them', async () => {
    const wrapper = mountMenu('offline')
    try {
      const menu = wrapper.get('[role="menu"]')
      await wrapper.vm.$nextTick()
      await menu.trigger('keydown', { key: 'ArrowDown' })
      const start = wrapper.get(item('start'))
      expect(document.activeElement).toBe(start.element)
      expect(start.attributes('aria-disabled')).toBe('true')
      await start.trigger('keydown', { key: 'Enter' })
      await start.trigger('click')
      expect(wrapper.emitted('start')).toBeUndefined()
      expect(wrapper.emitted('input')).toBeUndefined()
    } finally {
      wrapper.destroy()
    }
  })

  it.each([
    { width: 1440, flyout: true, left: false },
    { width: 1440, flyout: true, left: true },
    { width: 390, flyout: false, left: false }
  ])('keeps Connection keyboard behavior at $width px (left flyout: $left)', async ({ width, flyout, left }) => {
    vi.stubGlobal('innerWidth', width)
    const wrapper = mountMenu('idle', true, true, {
      hasConnection: true
    })
    try {
      if (left) vi.spyOn(wrapper.get('.home-card-menu').element, 'getBoundingClientRect').mockReturnValue(new DOMRect(1100, 0, 236, 32))
      await wrapper.vm.$nextTick()
      const connection = wrapper.get(item('connection'))
      const connectionButton = connection.element as HTMLButtonElement
      connectionButton.focus()
      expect(wrapper.find(item('connect-local')).exists()).toBe(false)
      expect(wrapper.find(item('connect-bluetooth')).exists()).toBe(false)
      expect(wrapper.text()).not.toContain('Show on network')
      await connection.trigger('keydown', { key: left ? 'ArrowLeft' : 'ArrowRight' })
      await wrapper.vm.$nextTick()
      const submenu = wrapper.get('[data-tid="card-connection-menu"]')
      expect(submenu.classes('home-card-menu__flyout')).toBe(flyout)
      expect(submenu.classes('home-card-menu__flyout--left')).toBe(left)
      expect(wrapper.find('[data-tid="card-menu"]').exists()).toBe(flyout)
      if (flyout) {
        expect(connection.attributes('aria-expanded')).toBe('true')
        expect(connection.attributes('aria-controls')).toBe(submenu.attributes('id'))
      }
      expect(wrapper.find(item('back')).exists()).toBe(false)
      const auto = submenu.get('[data-tid="connection-prefer-auto"]')
      expect(document.activeElement).toBe(auto.element)
      expect(submenu.get('[data-tid="connection-prefer-lan"]').attributes('aria-disabled')).toBe('true')
      expect(submenu.get('[data-tid="connection-badge-lan"]').text()).toBe('Unavailable')
      await auto.trigger('keydown', { key: left ? 'ArrowRight' : 'ArrowLeft' })
      await wrapper.vm.$nextTick()
      expect(document.activeElement).toBe(wrapper.get(item('connection')).element)
      await wrapper.get(item('connection')).trigger('click')
      await wrapper.get('[data-tid="connection-action-cloud"]').trigger('click')
      expect(wrapper.emitted('connection-action')).toEqual([[{ route: 'cloud', kind: 'connect' }]])
    } finally {
      wrapper.destroy()
      vi.unstubAllGlobals()
    }
  })

  it('is drawn at the app\'s root, above every notice, comes back to its card as it closes, and opens again', async () => {
    const app = document.body.appendChild(document.createElement('div'))
    app.setAttribute('data-app', 'true')
    const wrapper = mountMenu()
    const menu = () => document.querySelector<HTMLElement>('.home-card-menu')
    // jsdom lays nothing out: the pin holds only what has a size.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 10, 236, 300))
    try {
      for (let i = 0; i < 2; i++) {
        await wrapper.setProps({ value: false })
        expect(menu()).toBeNull()
        await wrapper.setProps({ value: true })
        await wrapper.vm.$nextTick()
        expect(menu()?.parentElement).toBe(app)
        expect(menu()?.contains(document.activeElement)).toBe(true)
      }
      wrapper.destroy()
      expect(menu()).toBeNull()
    } finally {
      vi.restoreAllMocks()
      app.remove()
    }
  })

  it('lock on signed-out Share', async () => {
    const wrapper = mountMenu('idle', true, false)
    try {
      const share = wrapper.get(item('share'))
      expect(share.attributes('aria-label')).toBe('Share…, needs an account')
      expect(share.find('[data-tid="card-menu-share-lock"]').exists()).toBe(true)
      await share.trigger('click')
      expect(wrapper.emitted('share')).toEqual([[]])
    } finally {
      wrapper.destroy()
    }
  })
})

describe('Networking submenu', () => {
  const submenu = '[data-tid="card-connection-menu"]'
  const networking = () => mountMenu('idle', true, true, { hasConnection: true })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('previews on hover without stealing focus and allows crossing the gap', async () => {
    vi.useFakeTimers()
    const wrapper = networking()
    try {
      await wrapper.vm.$nextTick()
      const trigger = wrapper.get(item('connection'))
      expect(trigger.text()).toContain('›')
      expect(trigger.attributes('aria-haspopup')).toBeUndefined()
      expect(trigger.attributes('aria-expanded')).toBe('false')
      await trigger.trigger('pointerenter', { pointerType: 'mouse' })
      expect(trigger.attributes('aria-expanded')).toBe('true')
      expect(document.activeElement).toBe(wrapper.get(item('open')).element)
      await trigger.trigger('pointerleave')
      await wrapper.get(submenu).trigger('pointerenter')
      await vi.advanceTimersByTimeAsync(250)
      expect(wrapper.get(submenu).attributes('role')).toBe('group')
      await wrapper.get(submenu).trigger('pointerleave')
      await vi.advanceTimersByTimeAsync(250)
      expect(wrapper.find(submenu).exists()).toBe(false)
    } finally {
      wrapper.destroy()
    }
  })

  it('pins an existing preview on click until another action is chosen', async () => {
    vi.useFakeTimers()
    const wrapper = networking()
    try {
      const trigger = wrapper.get(item('connection'))
      await trigger.trigger('pointerenter')
      await trigger.trigger('click')
      await trigger.trigger('pointerleave')
      await wrapper.get(submenu).trigger('pointerleave')
      await vi.advanceTimersByTimeAsync(250)
      expect(trigger.attributes('aria-expanded')).toBe('true')
      await wrapper.get(item('details')).trigger('click')
      expect(wrapper.emitted('input')).toEqual([[false]])
      expect(wrapper.emitted('details')).toEqual([[]])
    } finally {
      wrapper.destroy()
    }
  })

  it('opens with ArrowRight even on a left flyout, moves with arrows and returns focus on Escape', async () => {
    const wrapper = networking()
    try {
      vi.spyOn(wrapper.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(780, 0, 236, 32))
      await wrapper.vm.$nextTick()
      const trigger = wrapper.get(item('connection'))
      ;(trigger.element as HTMLButtonElement).focus()
      await trigger.trigger('keydown', { key: 'ArrowRight' })
      await wrapper.vm.$nextTick()
      const panel = wrapper.get(submenu)
      const first = panel.get('[data-tid="connection-prefer-auto"]')
      expect(document.activeElement).toBe(first.element)
      await first.trigger('keydown', { key: 'ArrowDown' })
      expect(document.activeElement).not.toBe(first.element)
      expect(panel.element.contains(document.activeElement)).toBe(true)
      await panel.trigger('keydown', { key: 'Escape' })
      await wrapper.vm.$nextTick()
      expect(trigger.attributes('aria-expanded')).toBe('false')
      expect(document.activeElement).toBe(trigger.element)
    } finally {
      wrapper.destroy()
    }
  })

  it('pins on a phone tap and dismisses on outside click', async () => {
    vi.stubGlobal('innerWidth', 390)
    const wrapper = networking()
    try {
      const trigger = wrapper.get(item('connection'))
      await trigger.trigger('pointerenter', { pointerType: 'touch' })
      expect(wrapper.find(submenu).exists()).toBe(false)
      await trigger.trigger('click', { pointerType: 'touch' })
      await wrapper.get(submenu).trigger('pointerleave')
      expect(wrapper.find(submenu).exists()).toBe(true)
      document.body.click()
      expect(wrapper.emitted('input')).toEqual([[false]])
    } finally {
      wrapper.destroy()
    }
  })
})

function mountRename () {
  return mount(RenamePrinterDialog, {
    propsData: { value: true, name: 'Studio M1', printerId: 'studio' },
    stubs: { M3Dialog: { template: '<div><slot/><slot name="actions"/></div>' } }
  })
}

describe('RenamePrinterDialog', () => {
  it.each(['', 'a'.repeat(41)])('rename validation rejects %j', async name => {
    const rename = vi.spyOn(cloudApi, 'renamePrinter')
    const wrapper = mountRename()
    try {
      await wrapper.get('input').setValue(name)
      await wrapper.get('form').trigger('submit')
      expect(wrapper.get('[role="alert"]').text()).toBe('Use 1 to 40 characters.')
      expect(rename).not.toHaveBeenCalled()
    } finally {
      wrapper.destroy()
    }
  })

  it.each(['é', '🖨'.repeat(40)])('rename validation trims and accepts %j', async name => {
    const rename = vi.spyOn(cloudApi, 'renamePrinter').mockResolvedValue({ ok: true, name })
    const wrapper = mountRename()
    try {
      await wrapper.get('input').setValue(`  ${name}  `)
      await wrapper.get('form').trigger('submit')
      expect(rename).toHaveBeenCalledWith('studio', name)
      await vi.waitFor(() => expect(wrapper.emitted('saved')).toEqual([[name]]))
      expect(wrapper.emitted('input')).toEqual([[false]])
    } finally {
      wrapper.destroy()
    }
  })

  it('shows the problem title and copyable code and request ID on failure', async () => {
    vi.spyOn(cloudApi, 'renamePrinter').mockRejectedValue(new CloudError('Conflict', 409, undefined, {
      code: 'name_taken',
      title: 'That name is already in use.',
      request_id: 'request-42'
    }))
    const wrapper = mountRename()
    try {
      await wrapper.get('form').trigger('submit')
      await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
      const alert = wrapper.get('[role="alert"]')
      expect(alert.text()).toContain('That name is already in use.')
      expect(alert.get('code').text()).toBe('name_taken · request-42')
      expect(wrapper.emitted('input')).toBeUndefined()
    } finally {
      wrapper.destroy()
    }
  })

  it('renames a local entry with the existing saved-instance action', async () => {
    const rename = vi.spyOn(cloudApi, 'renamePrinter')
    const dispatch = vi.fn()
    const wrapper = mount(RenamePrinterDialog, {
      propsData: { value: true, name: 'Studio M1', localApiUrl: 'http://studio.local' },
      mocks: { $store: { dispatch } },
      stubs: { M3Dialog: { template: '<div><slot/><slot name="actions"/></div>' } }
    })
    try {
      await wrapper.get('input').setValue('Workshop M1')
      await wrapper.get('form').trigger('submit')
      expect(dispatch).toHaveBeenCalledWith('config/relocateInstance', {
        apiUrl: 'http://studio.local',
        changes: { name: 'Workshop M1' }
      })
      expect(rename).not.toHaveBeenCalled()
      expect(wrapper.emitted('saved')).toEqual([['Workshop M1']])
    } finally {
      wrapper.destroy()
    }
  })
})
