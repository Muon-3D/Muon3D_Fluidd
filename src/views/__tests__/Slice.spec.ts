import Vue from 'vue'
import { createLocalVue, shallowMount } from '@vue/test-utils'
import VueRouter from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Slice from '../Slice.vue'
import { CROSS_ORIGIN_SANDBOX, resetSlicerProbe } from '@/services/slicer-bridge/slicerUrl'
import { foreignRegistry, foreignSlug } from '@/services/foreign-printers/registry'
import type { ConfirmRequest } from '@/services/slicer-bridge/vendor/printer-client/bridge/host'
import * as preprint from '@/services/jobs/preprint'
import { libraryPromise } from '@/services/library/promise'
import { libraryState, resetLibrary } from '@/services/library/store'

const EMBED_HTML = '<!doctype html><html><head><meta name="muon3d-embed-hosts" content="\'self\'" /><title>Muon3D Slicer</title></head></html>'
const FLUIDD_HTML = '<!doctype html><html><head><title>Fluidd</title></head><body><div id="app"></div></body></html>'

/** Lets the probe's answer, and the frame it lets in, settle. */
const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0))

/** What this origin answers for /slicer/embed.html. */
function serve (status: number, body: string) {
  const fetch = vi.fn<[string, RequestInit?], Promise<Response>>(async () => new Response(body, { status, headers: { 'Content-Type': 'text/html' } }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

async function mountSlice (confirm: (message: string) => Promise<boolean> = async () => true, options: Record<string, unknown> = {}) {
  const store = {
    state: { config: { apiUrl: '' }, socket: { acceptingNotifications: false }, printer: { printer: {} } },
    getters: { 'socket/getConnectionState': false },
    subscribeAction: () => () => {}
  }
  const wrapper = shallowMount(Slice, {
    mocks: {
      $store: store,
      $httpClient: { get: vi.fn(), post: vi.fn() },
      $vuetify: { theme: { dark: true }, breakpoint: { mobile: false } },
      $t: (key: string) => key,
      $tc: (key: string) => key,
      $confirm: confirm
    },
    stubs: { 'print-confirm-dialog': true, 'v-alert': true },
    ...options,
    // Fluidd's theme and density, set here rather than through the mocked $vuetify, which the host reads after the probe.
    computed: { theme: () => 'dark', density: () => 'compact', isMobileViewport: () => false, ...(options.computed as object | undefined) }
  })
  await flushPromises()
  await wrapper.vm.$nextTick()
  return wrapper
}

const request = (signal = new AbortController().signal): ConfirmRequest => ({
  printer: { key: 'a'.repeat(64), name: 'Walnut', model: 'Muon3D M1', route: 'local', role: 'operator', online: true },
  paths: ['a.gcode'],
  mode: 'start',
  plateClear: 'not-needed',
  signal
})

describe('Slice', () => {
  it('does not frame or connect the M1 slicer from a foreign printer page', async () => {
    const record = { id: 'foreign-slice', kind: 'octoprint' as const, name: 'Octo', host: '192.168.1.9', via: 'direct' as const, formFactor: 'bed-slinger' as const, credentialsRef: null, addedAt: 0 }
    foreignRegistry.records.push(record)
    const fetch = serve(200, EMBED_HTML)
    try {
      const localVue = createLocalVue()
      localVue.use(VueRouter)
      const router = new VueRouter({ mode: 'abstract', routes: [{ path: '/:printer', component: Slice }] })
      await router.push(`/${foreignSlug(record)}`)
      const wrapper = await mountSlice(undefined, { localVue, router })
      expect(wrapper.find('iframe').exists()).toBe(false)
      expect((wrapper.vm as any).host).toBeNull()
      expect(fetch).not.toHaveBeenCalled()
      wrapper.destroy()
    } finally { foreignRegistry.records.splice(0) }
  })

  beforeEach(() => {
    resetSlicerProbe()
    serve(200, EMBED_HTML)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('frames the slicer\'s embed.html once it answers and its host listens, with no sandbox on this origin', async () => {
    const fetch = serve(200, EMBED_HTML)
    const wrapper = await mountSlice()
    const embed = new URL('/slicer/embed.html', window.location.href).href
    expect(fetch).toHaveBeenCalledWith(embed, expect.objectContaining({ cache: 'no-store' }))
    const frame = wrapper.find('iframe').element as HTMLIFrameElement
    expect(frame.src).toBe(embed)
    expect(frame.getAttribute('title')).toBe('Muon3D Slicer')
    expect(frame.hasAttribute('sandbox')).toBe(false)
    expect((wrapper.vm as any).host).not.toBeNull()
    wrapper.destroy()
  })

  it("keeps the slicer's change of what's loaded on the printer: the material while idle, the colour any time", async () => {
    const printer = Vue.observable({ printing: false })
    const choices = [{ name: 'PLA', nozzle: 215, bed: 60, colour: '#E8A53B', presetId: null }, { name: 'PETG', nozzle: 240, bed: 80, colour: '#5B7FD6', presetId: null }]
    const wrapper = await mountSlice(undefined, {
      computed: {
        materialChoices: () => choices,
        loadedMaterial: () => choices[0],
        loadedColour: () => null,
        printerPrinting: () => printer.printing,
        printerPaused: () => false
      }
    })
    const vm = wrapper.vm as any
    vm.setLoadedMaterial = vi.fn()
    vm.setLoadedColour = vi.fn()

    vm.takeMaterial({ material: 'petg', colour: '#1A2B3C' })
    expect(vm.setLoadedMaterial).toHaveBeenCalledWith(choices[1])
    expect(vm.setLoadedColour).toHaveBeenCalledWith('#1A2B3C')

    printer.printing = true
    vm.setLoadedMaterial.mockClear()
    vm.takeMaterial({ material: 'PETG', colour: null })
    expect(vm.setLoadedMaterial).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('on a printer with the filament record, the slicer change is ONE MUON_SET_FILAMENT with SOURCE=file, never SAVE_VARIABLE (KAN-9484)', async () => {
    const choices = [{ name: 'PLA', nozzle: 215, bed: 60, colour: '#E8A53B', presetId: null }, { name: 'PETG', nozzle: 240, bed: 80, colour: '#5B7FD6', presetId: null }]
    const sent: string[] = []
    const wrapper = await mountSlice(undefined, {
      computed: {
        materialChoices: () => choices,
        loadedMaterial: () => choices[0],
        loadedColour: () => '#E8A53B',
        hasFilamentRecord: () => true,
        printerPrinting: () => false,
        printerPaused: () => false
      },
      methods: { sendGcode: (g: string) => { sent.push(g) } }
    })
    const vm = wrapper.vm as any
    vm.takeMaterial({ material: 'petg', colour: '#1A2B3C' })
    expect(sent).toEqual(['MUON_SET_FILAMENT MATERIAL=PETG COLOUR="#1A2B3C" SOURCE=file'])
    sent.length = 0
    vm.takeMaterial({ material: 'PLA', colour: '#e8a53b' })
    vm.takeMaterial({ material: 'PLA', colour: '#invalid' })
    vm.takeMaterial({ material: 'unknown', colour: '#123456' })
    expect(sent).toEqual([])
    wrapper.destroy()
  })

  it('keeps the spool name and source during a print, even on a colour change', async () => {
    const pla = { name: 'PLA' }
    const setFilament = vi.fn()
    const wrapper = await mountSlice(undefined, {
      computed: {
        materialChoices: () => [pla],
        loadedMaterial: () => pla,
        hasFilamentRecord: () => true,
        printerPrinting: () => true,
        printerPaused: () => false
      },
      methods: { setFilament }
    })
    ;(wrapper.vm as any).takeMaterial({ material: 'PLA', colour: '#123456' })
    expect(setFilament).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('keeps the frame hidden behind "Opening the slicer" until the slicer has said hello and drawn', async () => {
    const wrapper = await mountSlice()
    const vm = wrapper.vm as any
    expect(wrapper.find('iframe').classes()).toContain('slice-view__frame--waiting')
    expect(wrapper.find('[data-tid=slice-opening]').exists()).toBe(true)

    // The welcome settled (its last try): the frame shows two frames later.
    vm.watchFeatures(0)
    expect(vm.ready).toBe(false)
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    await wrapper.vm.$nextTick()
    expect(vm.ready).toBe(true)
    expect(wrapper.find('iframe').classes()).not.toContain('slice-view__frame--waiting')
    expect(wrapper.find('[data-tid=slice-opening]').exists()).toBe(false)
    wrapper.destroy()
  })

  it('shows an older slicer that never says hello a moment after its page loads', async () => {
    const wrapper = await mountSlice()
    const vm = wrapper.vm as any
    vi.useFakeTimers()
    try {
      vm.onFrameLoad()
      vi.advanceTimersByTime(2900)
      expect(vm.ready).toBe(false)
      vi.advanceTimersByTime(200)
      expect(vm.ready).toBe(true)
    } finally {
      vi.useRealTimers()
      wrapper.destroy()
    }
  })

  it.each([
    ['a 404 (an image without the slicer)', 404, 'Not Found'],
    ['Fluidd\'s own index.html (the SPA fallback)', 200, FLUIDD_HTML]
  ])('frames nothing and says so when the slicer does not answer: %s', async (_case, status, body) => {
    serve(status, body)
    const wrapper = await mountSlice()
    expect(wrapper.find('iframe').exists()).toBe(false)
    expect(wrapper.find('[data-tid=slice-missing]').exists()).toBe(true)
    expect((wrapper.vm as any).host).toBeNull()
    wrapper.destroy()
  })

  it('sandboxes a slicer on another origin, never letting it navigate this page', async () => {
    const fetch = serve(404, '')
    const wrapper = await mountSlice(undefined, { computed: { url: () => new URL('https://slicer.example/embed.html') } })
    expect(fetch).not.toHaveBeenCalled()
    const frame = wrapper.find('iframe').element as HTMLIFrameElement
    expect(frame.getAttribute('sandbox')).toBe(CROSS_ORIGIN_SANDBOX)
    expect(CROSS_ORIGIN_SANDBOX.split(' ')).toEqual(expect.arrayContaining(['allow-scripts', 'allow-same-origin']))
    expect(CROSS_ORIGIN_SANDBOX).not.toMatch(/allow-top-navigation/)
    expect(frame.src).toBe('https://slicer.example/embed.html')
    wrapper.destroy()
  })

  it('asks a network printer its identity through Fluidd\'s own client, every status read there', async () => {
    const wrapper = await mountSlice()
    const vm = wrapper.vm as any
    const get = vm.$httpClient.get as ReturnType<typeof vi.fn>
    get.mockResolvedValueOnce({ status: 200, data: { result: { name: 'walnut' } } })
    get.mockResolvedValueOnce({ status: 401, data: {} })
    const ask = vm.identityFetcher()
    await expect(ask('http://192.0.2.10')).resolves.toEqual({ result: { name: 'walnut' } })
    await expect(ask('http://192.0.2.10')).rejects.toThrow('401')
    expect(get).toHaveBeenCalledWith('/server/muon/identity', expect.objectContaining({ baseURL: 'http://192.0.2.10', responseType: 'json' }))
    expect(get.mock.calls[0][1].validateStatus(401)).toBe(true)
    wrapper.destroy()
  })

  it('shows one dialog at a time and answers it with the person\'s choice', async () => {
    const wrapper = await mountSlice()
    const vm = wrapper.vm as any
    const first = vm.confirm(request())
    expect(vm.dialogRequest).toEqual({ printer: 'Walnut', paths: ['a.gcode'], mode: 'start', plateClear: 'not-needed' })
    await expect(vm.confirm(request())).rejects.toMatchObject({ kind: 'busy' })
    vm.handleAnswer({ choice: 'print', plateClear: false })
    await expect(first).resolves.toEqual({ choice: 'print', plateClear: false })
    expect(vm.dialogRequest).toBeNull()
    wrapper.destroy()
  })

  describe('the material check before a print from Slice (KAN-12617)', () => {
    /** The dialog's "loaded" for a printer whose record says this. */
    const loadedWith = async (variables: Record<string, unknown>, loaded = true) => {
      const record = variables.muon_filament as { material: string } | undefined
      const name = record?.material ?? (variables.muon_material as string)
      const wrapper = await mountSlice(undefined, {
        computed: { loadedFilament: () => ({ loaded, name }), loadedColour: () => '#112233' }
      })
      ;(wrapper.vm as any).$store.state.printer.printer = { save_variables: { variables } }
      const answer = (Slice as any).options.computed.dialogLoaded.get.call(wrapper.vm)
      wrapper.destroy()
      return answer
    }
    const record = (material: string, source: string | null) => ({ muon_filament: { v: 1, loaded: true, material, colour: null, name: null, source } })
    const says = async (variables: Record<string, unknown>, wants: string) => preprint.materialWords(wants, await loadedWith(variables)).middle

    it('never says Matches for a filament picked in the slicer: that is what the file is for, not what is in the printer', async () => {
      // PLA is in the printer. PETG picked in the slicer's drawer writes PETG with SOURCE=file.
      expect(await says(record('PETG', 'file'), 'PETG')).toBe('Check by eye')
      expect(await says(record('PETG', 'file'), 'PLA')).toBe('Check by eye')
      // And it is not shown as loaded beside the file either.
      expect((await loadedWith(record('PETG', 'file'))).name).toBeNull()
    })

    it('says Matches once a person has said so on the printer or in Control', async () => {
      expect(await says(record('PETG', 'user'), 'PETG')).toBe('Matches')
      expect(await says(record('PETG', 'spool'), 'PETG')).toBe('Matches')
      expect(await says(record('PLA', 'user'), 'PETG')).toBe("Doesn't match")
    })

    it('takes nobody\'s word where the printer does not keep whose it is: a difference is said, agreement is not', async () => {
      expect(await says(record('PETG', null), 'PETG')).toBe('Check by eye')
      expect(await says({ muon_material: 'PETG' }, 'PETG')).toBe('Check by eye')
      expect(await says({ muon_material: 'PLA' }, 'PETG')).toBe("Doesn't match")
    })

    it('an empty printer is empty, whoever picked the filament', async () => {
      expect(preprint.materialWords('PETG', await loadedWith(record('PETG', 'file'), false)).middle).toBe('Load it first')
    })

    it('asks the printer what the file it was just sent is for, never what was kept of an older file of that name', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      try {
        const mounted = mountSlice()
        await vi.advanceTimersByTimeAsync(10)
        const wrapper = await mounted
        const vm = wrapper.vm as any
        // Kept from the file that was there before under the same name.
        vm.$store.getters['files/getFile'] = () => ({ filament_type: 'PLA', estimated_time: 60 })
        const get = vm.$httpClient.get as ReturnType<typeof vi.fn>
        get.mockReset()
        get.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ status: 404, data: {} }).mockResolvedValue({ status: 200, data: { result: { filament_type: 'PETG;PETG' } } })
        const pending = vm.confirm(request())
        expect(vm.dialogMaterial).toBeNull()
        await vi.advanceTimersByTimeAsync(3000)
        expect(get.mock.calls.map(c => [c[0], c[1].params])).toEqual(Array(3).fill(['/server/files/metadata', { filename: 'a.gcode' }]))
        expect(vm.dialogMaterial).toEqual({ material: 'PETG', colour: null })
        vm.handleAnswer({ choice: 'upload-only' })
        await pending

        // The next print asks about its own file, and a dialog answered meanwhile is not told.
        const next = vm.confirm(request())
        expect(vm.dialogMaterial).toBeNull()
        vm.handleAnswer({ choice: 'upload-only' })
        await next
        await vi.advanceTimersByTimeAsync(3000)
        expect(vm.dialogMaterial).toBeNull()
        wrapper.destroy()
      } finally {
        vi.useRealTimers()
      }
    })
  })

  it('closes the dialog when its request ends first (a switch, the frame\'s cancel): nothing starts', async () => {
    const wrapper = await mountSlice()
    const vm = wrapper.vm as any
    const abort = new AbortController()
    const pending = vm.confirm(request(abort.signal))
    abort.abort()
    await expect(pending).rejects.toThrow('The request ended')
    expect(vm.dialogRequest).toBeNull()
    vm.handleAnswer({ choice: 'print', plateClear: false })
    wrapper.destroy()
  })

  it('grants the slicer the account\'s Library, and tells it when the Library changes (library.status)', async () => {
    const wrapper = await mountSlice(undefined, { attachTo: document.body })
    const vm = wrapper.vm as any
    const frame = wrapper.find('iframe').element as HTMLIFrameElement
    const welcomes: Array<{ capabilities: string[] }> = []
    vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(((message: { capabilities: string[] }) => { welcomes.push(message) }) as never)
    window.dispatchEvent(new MessageEvent('message', {
      source: frame.contentWindow,
      origin: window.location.origin,
      data: { protocol: 'printer-bridge', type: 'hello', versions: [1], app: 'muon3d-slicer', appVersion: '0.4.0', nonce: '0'.repeat(32), features: ['library'] }
    }))
    expect(welcomes).toHaveLength(1)
    expect(welcomes[0].capabilities).toContain('library')

    const sent = vi.spyOn(vm.host.bridge, 'libraryStatus')
    resetLibrary('someone')
    await vm.$nextTick()
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ signedIn: true, enabled: false }))
    resetLibrary(null)
    wrapper.destroy()
  })

  it.each([
    ['no promise to a slicer whose card cannot show the words', ['library'], false],
    ['the whole promise to one that says it shows them', ['library', 'library.words'], true]
  ])('sends %s (KAN-12605)', async (_name, features, given) => {
    const wrapper = await mountSlice(undefined, { attachTo: document.body })
    const vm = wrapper.vm as any
    const frame = wrapper.find('iframe').element as HTMLIFrameElement
    vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation((() => {}) as never)
    window.dispatchEvent(new MessageEvent('message', {
      source: frame.contentWindow,
      origin: window.location.origin,
      data: { protocol: 'printer-bridge', type: 'hello', versions: [1], app: 'muon3d-slicer', appVersion: '0.6.0', nonce: '0'.repeat(32), features }
    }))
    const sent = vi.spyOn(vm.host.bridge, 'libraryStatus')
    resetLibrary('someone')
    Object.assign(libraryState, { checked: true, promiseVersion: '2026-10-13' })
    await vm.$nextTick()
    const last = sent.mock.calls.at(-1)?.[0] as { promise: { version: string, summary: string } | null }
    expect(last.promise).toEqual(given ? expect.objectContaining({ version: '2026-10-13', summary: libraryPromise('2026-10-13')?.summary }) : null)
    resetLibrary(null)
    wrapper.destroy()
  })

  it.each([
    ['a slicer with no mode', ['ui.look', 'printer.setup', 'printer.material']],
    ['an older slicer that still asks for ui.mode', ['ui.look', 'ui.mode', 'printer.setup', 'printer.material']]
  ])('tells %s no Simple or Pro, in the welcome or after it, whatever the Pro switch says (KAN-550)', async (_name, features) => {
    const wrapper = await mountSlice(undefined, { attachTo: document.body })
    const vm = wrapper.vm as any
    const frame = wrapper.find('iframe').element as HTMLIFrameElement
    const welcomes: Array<Record<string, unknown> & { capabilities: string[] }> = []
    vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(((message: Record<string, unknown> & { capabilities: string[] }) => { welcomes.push(message) }) as never)
    window.dispatchEvent(new MessageEvent('message', {
      source: frame.contentWindow,
      origin: window.location.origin,
      data: { protocol: 'printer-bridge', type: 'hello', versions: [1], app: 'muon3d-slicer', appVersion: '0.3.0', nonce: '0'.repeat(32), features }
    }))
    expect(welcomes).toHaveLength(1)
    expect(welcomes[0].capabilities).not.toContain('ui.mode')
    expect('mode' in welcomes[0]).toBe(false)

    // The host no longer has a way to send a mode at all (printer-client from muon3d-slicer d0b2f589).
    expect('setMode' in vm.host.bridge).toBe(false)
    await vm.$nextTick()
    expect(welcomes).toHaveLength(1)
    wrapper.destroy()
  })

  it('opens a print from the Library once the slicer shows, and drops it from the address', async () => {
    const wrapper = await mountSlice(undefined, { computed: { routeQuery: () => ({ library: 'item-7', version: '2', from: 'x' }) } })
    const vm = wrapper.vm as any
    vm.replaceQuery = vi.fn()
    vm.host.close()
    const open = vi.fn()
    vm.host = { bridge: { connected: true, clientFeatures: ['ui.look', 'library'], libraryOpen: open, libraryStatus: vi.fn() }, close: () => {}, refresh: () => {}, printer: () => null }
    vm.ready = false
    vm.openFromLibrary()
    expect(open).not.toHaveBeenCalled()
    vm.ready = true
    vm.openFromLibrary()
    expect(open).toHaveBeenCalledWith({ item: 'item-7', version: 2 })
    expect(vm.replaceQuery).toHaveBeenCalledWith({ from: 'x' })
    wrapper.destroy()
  })

  it('tells a slicer that predates the Library nothing, and drops the print from the address', async () => {
    const wrapper = await mountSlice(undefined, { computed: { routeQuery: () => ({ library: 'item-7' }) } })
    const vm = wrapper.vm as any
    vm.replaceQuery = vi.fn()
    vm.host.close()
    const open = vi.fn()
    vm.host = { bridge: { connected: true, clientFeatures: ['ui.look'], libraryOpen: open, libraryStatus: vi.fn() }, close: () => {}, refresh: () => {}, printer: () => null }
    vm.ready = true
    vm.openFromLibrary()
    expect(open).not.toHaveBeenCalled()
    expect(vm.replaceQuery).toHaveBeenCalledWith({})
    wrapper.destroy()
  })

  it('asks before leaving only while the slicer has changes it has not saved', async () => {
    const confirm = vi.fn(async () => false)
    const wrapper = await mountSlice(confirm)
    const vm = wrapper.vm as any
    const next = vi.fn()
    await vm.beforeRouteLeave({}, {}, next)
    expect(next).toHaveBeenLastCalledWith()
    vm.dirty = true
    await vm.beforeRouteLeave({}, {}, next)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(next).toHaveBeenLastCalledWith(false)
    wrapper.destroy()
  })
})

describe('Slice layout: the slicer is the page', () => {
  beforeEach(() => { resetSlicerProbe() })
  afterEach(() => {
    vi.unstubAllGlobals()
    resetSlicerProbe()
  })

  it('frames the slicer as the page: a title for screen readers, and no heading, chips or card of its own', async () => {
    serve(200, EMBED_HTML)
    const wrapper = await mountSlice(undefined, {
      computed: { socketConnected: () => true, loadedMaterial: () => ({ name: 'PLA', colour: '#00AA88' }), loadedColour: () => '#00AA88' }
    })
    expect(wrapper.get('[data-tid=page-title]').text()).toBe('Slice')
    expect(wrapper.get('[data-tid=page-title]').classes()).toContain('d-sr-only')
    expect(wrapper.get('[data-tid=slice-view] > iframe').attributes('title')).toBe('Muon3D Slicer')
    expect(wrapper.find('.slice-head').exists()).toBe(false)
    expect(wrapper.find('[data-tid=slice-tile]').exists()).toBe(false)
    expect(wrapper.find('[data-tid=slice-printer]').exists()).toBe(false)
    expect(wrapper.get('[data-tid=slice-opening]').text()).toBe('Opening the slicer…')
    wrapper.destroy()
  })

  it('shows a missing slicer in the page and frames it once Look again finds it', async () => {
    serve(404, 'Not Found')
    const wrapper = await mountSlice()
    expect(wrapper.get('[data-tid=slice-missing]').text()).toContain('app.slicer.msg.no_slicer')
    serve(200, EMBED_HTML)
    await wrapper.get('[data-tid=slice-retry]').trigger('click')
    await flushPromises()
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-tid=slice-missing]').exists()).toBe(false)
    expect(wrapper.find('[data-tid=slice-view] > iframe').exists()).toBe(true)
    wrapper.destroy()
  })
})
