import { beforeEach, describe, expect, it, vi } from 'vitest'
import { startNearby, stopNearby } from '@/services/muon-ble/nearby'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

vi.mock('@/services/muon-ble/nearby', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-ble/nearby')>(),
  startNearby: vi.fn(async () => {}),
  stopNearby: vi.fn()
}))

const source = readFileSync(resolve(process.cwd(), 'src/components/printers/FindPrinterDialog.vue'), 'utf8')

// The popup is a native <dialog> over the shared page, so its copy is pinned here
// against the storyboard (frames 2.1c to 2.1f) without mounting the whole page.
describe('Find printer copy (frames 2.1c to 2.1f)', () => {
  it('says to type the IP address on the printer’s screen, and never muon.local', () => {
    expect(source).toContain('Type the IP address shown on the printer’s screen, under Settings › Network.')
    expect(source).toContain('placeholder="192.168.1.42"')
    expect(source).not.toContain('muon.local')
  })

  it('ends with the troubleshooting guide and Contact support', () => {
    expect(source).toContain('data-tid="find-contact-support"')
    expect(source).toContain('Contact support')
  })

  it('keeps "N s ago" and the seconds out of the live region', () => {
    expect(source).toContain('<span aria-hidden="true">{{ result.relative }}</span>')
    expect(source).toMatch(/:aria-hidden="chooserError \? undefined : 'true'"/)
  })

  it('on a phone sits under the top bar and shows each check as a card', () => {
    expect(source).toContain('--fp-top')
    expect(source).toMatch(/@media \(max-width: 599px\)[\s\S]*\.fp__check \{[^}]*border-radius: var\(--m3d-radius-float\)/)
  })
})

describe('Find printer behaviour', () => {
  /** A controllable (max-width: 599px): the page can be moved between phone and desktop, and the listeners are kept. */
  const media = { phone: true, listeners: new Set<() => void>() }

  async function open (phone: boolean, route = 'Printers') {
    const [{ shallowMount, createLocalVue }, { default: FindPrinterDialog }, Vuex, VueRouter] = await Promise.all([
      import('@vue/test-utils'), import('../FindPrinterDialog.vue'), import('vuex'), import('vue-router')
    ])
    const localVue = createLocalVue()
    localVue.use(Vuex.default)
    const Router = VueRouter.default
    localVue.use(Router)
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
    media.phone = phone
    media.listeners.clear()
    window.matchMedia = ((query: string) => ({
      get matches () { return /max-width: 599px/.test(query) && media.phone },
      media: query,
      addEventListener: (_: string, listener: () => void) => { media.listeners.add(listener) },
      removeEventListener: (_: string, listener: () => void) => { media.listeners.delete(listener) }
    })) as unknown as typeof window.matchMedia
    const opener = document.createElement('button')
    document.body.appendChild(opener)
    const store = new Vuex.default.Store({ state: { config: { hostConfig: null, uiSettings: {} } }, getters: {} })
    const router = new Router({ mode: 'abstract', routes: [{ path: '/', name: route, component: { render: () => null } }] })
    await router.push('/').catch(() => {})
    const w = shallowMount(FindPrinterDialog, {
      localVue,
      store,
      router,
      propsData: { opener },
      stubs: { 'frame-icon': true }
    })
    await w.vm.$nextTick()
    return w
  }

  const settle = () => new Promise(resolve => window.setTimeout(resolve, 50))

  beforeEach(async () => {
    await settle()
    history.replaceState(null, '')
  })

  const layoutChanged = (phone: boolean) => {
    media.phone = phone
    for (const listener of [...media.listeners]) listener()
  }

  it('on a phone opens with one history entry, and closing pops it', async () => {
    const before = history.length
    const w = await open(true)
    expect(history.length).toBe(before + 1)
    expect(history.state?.findPrinter).toBe(true)
    ;(w.vm as unknown as { close: () => void }).close()
    await settle()
    expect(history.state?.findPrinter).toBeUndefined()
    w.destroy()
  })

  it('on a desktop pushes no history entry', async () => {
    const before = history.length
    const w = await open(false)
    expect(history.length).toBe(before)
    expect(history.state?.findPrinter).toBeUndefined()
    w.destroy()
  })

  it('follows a change between desktop and phone while open, and lets go of its listeners on close', async () => {
    const w = await open(false)
    expect(media.listeners.size).toBeGreaterThan(0)
    const push = vi.spyOn(history, 'pushState')
    const back = vi.spyOn(history, 'back')
    layoutChanged(true)
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0][0]).toMatchObject({ findPrinter: true })
    layoutChanged(false)
    // No longer a page: its entry is popped.
    expect(back).toHaveBeenCalledTimes(1)
    await settle()
    ;(w.vm as unknown as { close: () => void }).close()
    expect(media.listeners.size).toBe(0)
    layoutChanged(true)
    expect(push).toHaveBeenCalledTimes(1)
    expect(back).toHaveBeenCalledTimes(1)
    push.mockRestore()
    back.mockRestore()
    w.destroy()
  })

  it('does not stop the shared Bluetooth listener when it closes', async () => {
    vi.mocked(startNearby).mockClear()
    vi.mocked(stopNearby).mockClear()
    const w = await open(false)
    expect(startNearby).toHaveBeenCalled()
    ;(w.vm as unknown as { close: () => void }).close()
    expect(stopNearby).not.toHaveBeenCalled()
    w.destroy()
    expect(stopNearby).not.toHaveBeenCalled()
  })

  it('leaves a new-tab or modified click on a link to the browser', async () => {
    const w = await open(false)
    const vm = w.vm as unknown as { goTo: (location: string, event?: Partial<MouseEvent>) => Promise<void> }
    const preventDefault = vi.fn()
    await vm.goTo('/help', { ctrlKey: true, button: 0, preventDefault })
    await vm.goTo('/help', { button: 1, preventDefault })
    expect(preventDefault).not.toHaveBeenCalled()
    await vm.goTo('/help', { button: 0, preventDefault })
    expect(preventDefault).toHaveBeenCalledTimes(1)
    w.destroy()
  })

  it('Scan for printers asks the Printers page to scan, in the click, and closes', async () => {
    const { EventBus } = await import('@/eventBus')
    const w = await open(false)
    const own = vi.fn(async () => {})
    ;(w.vm as unknown as { onScan: () => Promise<void> }).onScan = own
    let inClick = false
    const asked = vi.fn(() => { inClick = true })
    EventBus.bus.$on('scan-printers', asked)
    await w.find('[data-tid="find-scan"]').trigger('click')
    EventBus.bus.$off('scan-printers', asked)
    // The page's own scan is what runs (so its notices show there), from the click's own call chain.
    expect(asked).toHaveBeenCalledTimes(1)
    expect(inClick).toBe(true)
    expect(own).not.toHaveBeenCalled()
    expect(w.emitted('close')).toHaveLength(1)
    w.destroy()
  })

  it('offers Scan for printers only on the Printers page, where its results show', async () => {
    const elsewhere = await open(false, 'Jobs')
    expect(elsewhere.find('[data-tid="find-scan"]').exists()).toBe(false)
    elsewhere.destroy()
    const here = await open(false)
    expect(here.find('[data-tid="find-scan"]').exists()).toBe(true)
    here.destroy()
  })
})
