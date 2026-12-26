import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cloudApi } from '@/services/muon-cloud/api'
import LinkPrinterDialog from '../LinkPrinterDialog.vue'
import { discoveryState, lanPrinterAt } from '@/services/muon-cloud/discovery'
import { nothingAnswers } from '../../../../tests/unit/nothing-answers'

// Nothing on a network answers here unless a test says so (KAN-13965).
nothingAnswers()

const showLanCode = vi.fn()

vi.mock('@/services/muon-cloud/discovery', async () => {
  const actual = await vi.importActual<typeof import('@/services/muon-cloud/discovery')>('@/services/muon-cloud/discovery')
  return {
    ...actual,
    showLanCode: (...a: unknown[]) => showLanCode(...a),
    discoverPrinters: vi.fn().mockResolvedValue(undefined),
    refreshLinkStates: vi.fn().mockResolvedValue(undefined),
    refreshCloudNearby: vi.fn().mockResolvedValue(undefined)
  }
})

const Plain = { template: '<div><slot /></div>' }
const Field = { props: ['value'], template: '<input :value="value" v-bind="$attrs" @input="$emit(\'input\', $event.target.value)">' }
const stubs = {
  VDialog: Plain,
  VCard: Plain,
  VCardTitle: Plain,
  VCardSubtitle: Plain,
  VCardText: Plain,
  VCardActions: Plain,
  VList: Plain,
  VListItem: Plain,
  VListItemIcon: Plain,
  VListItemContent: Plain,
  VListItemTitle: Plain,
  VListItemSubtitle: Plain,
  VSpacer: Plain,
  VBtn: Plain,
  AppBtn: Plain,
  VAlert: Plain,
  VIcon: Plain,
  VProgressCircular: Plain,
  VTextField: Field
}

const HOST = 'muon-sloe-b26d.local'
const NOW = Date.UTC(2026, 11, 8, 12, 0, 0)

async function openFor (expiresAt: number | null) {
  showLanCode.mockResolvedValue({ phase: 'code', ...(expiresAt === null ? {} : { expires_at: expiresAt }) })
  const wrapper = mount(LinkPrinterDialog, { propsData: { value: true, initialHost: HOST }, stubs })
  await vi.advanceTimersByTimeAsync(0)
  return wrapper
}

describe('LinkPrinterDialog code countdown', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    showLanCode.mockReset()
    discoveryState.found = []
    discoveryState.cloud = []
  })
  afterEach(() => { vi.useRealTimers() })

  it('binds manual entry to the chosen tile and waits for panel confirmation', async () => {
    discoveryState.cloud = ['hazel', 'newt'].map(printerId => ({ printerId, name: printerId, model: 'M1', linked: false, localAddrs: [] }))
    const claim = vi.spyOn(cloudApi, 'claim').mockResolvedValue({ printer_id: 'hazel', name: 'Hazel', state: 'awaiting_confirmation', expires_at: 1 })
    const wrapper = mount(LinkPrinterDialog, { propsData: { value: true, expectedPrinterId: 'hazel' }, stubs })
    try {
      expect(wrapper.text()).toContain('hazel')
      expect(wrapper.text()).not.toContain('newt')
      await wrapper.get('input[data-tid="link-code-input"]').setValue('123456')
      await vi.advanceTimersByTimeAsync(0)
      expect(claim).toHaveBeenCalledWith('123456', 'hazel')
      expect(wrapper.text()).toContain('Confirm on the printer')
    } finally { wrapper.destroy(); claim.mockRestore() }
  })

  it('asks the printer at the route host even when the LAN search did not list it', async () => {
    const wrapper = await openFor(NOW / 1000 + 120)
    expect(showLanCode).toHaveBeenCalledWith(`http://${HOST}`)
    wrapper.destroy()
  })

  it('counts down from /server/muon/link expires_at, on this clock', async () => {
    const wrapper = await openFor(NOW / 1000 + 120)
    expect(wrapper.find('[data-tid="link-code-expiry"]').text()).toBe('The code on the printer expires in 2:00.')
    await vi.advanceTimersByTimeAsync(3000)
    expect(wrapper.find('[data-tid="link-code-expiry"]').text()).toBe('The code on the printer expires in 1:57.')
    wrapper.destroy()
  })

  it('shows no countdown when the printer clock is years behind', async () => {
    const wrapper = await openFor(Date.UTC(2021, 0, 1) / 1000 + 300)
    expect(wrapper.find('[data-tid="link-code-expiry"]').exists()).toBe(false)
    wrapper.destroy()
  })

  it('shows no countdown when the printer gave no expiry', async () => {
    const wrapper = await openFor(null)
    expect(wrapper.find('[data-tid="link-code-expiry"]').exists()).toBe(false)
    wrapper.destroy()
  })

  it('stops the countdown clock when the dialog closes', async () => {
    const wrapper = await openFor(NOW / 1000 + 120)
    const clear = vi.spyOn(window, 'clearInterval')
    await wrapper.setProps({ value: false })
    expect(clear).toHaveBeenCalled()
    expect((wrapper.vm as unknown as { clock: number | null }).clock).toBeNull()
    wrapper.destroy()
  })

  it('keeps focus and ends at "123 456" while typing the digits, and a letter changes nothing', async () => {
    const wrapper = mount(LinkPrinterDialog, { propsData: { value: true }, stubs, attachTo: document.body })
    await vi.advanceTimersByTimeAsync(0)
    const field = () => wrapper.find('input[data-tid="link-code-input"]').element as HTMLInputElement
    field().focus()
    let typed = ''
    for (const d of '123456') {
      typed = (field().value.replace(/\D/g, '')) + d
      field().value = typed
      field().dispatchEvent(new Event('input'))
      await wrapper.vm.$nextTick()
      expect(document.activeElement).toBe(field())
    }
    expect(field().value).toBe('123 456')
    wrapper.destroy()
  })

  it('a letter leaves the code and the focus alone', async () => {
    const wrapper = mount(LinkPrinterDialog, { propsData: { value: true }, stubs, attachTo: document.body })
    await vi.advanceTimersByTimeAsync(0)
    const field = () => wrapper.find('input[data-tid="link-code-input"]').element as HTMLInputElement
    field().focus()
    field().value = '123'
    field().dispatchEvent(new Event('input'))
    await wrapper.vm.$nextTick()
    field().value = '123x'
    field().dispatchEvent(new Event('input'))
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    expect(field().value).toBe('123')
    expect(document.activeElement).toBe(field())
    wrapper.destroy()
  })
})

describe('lanPrinterAt', () => {
  it('a bare host is http, a secure name https', () => {
    expect(lanPrinterAt('muon-sloe.local').apiUrl).toBe('http://muon-sloe.local')
    expect(lanPrinterAt('abcdefghijklmnopqrst.muonlan.net').apiUrl).toBe('https://abcdefghijklmnopqrst.muonlan.net')
  })
  it('keeps the scheme and port of a full address', () => {
    const p = lanPrinterAt('https://x.local:7125/')
    expect(p).toMatchObject({ host: 'x.local:7125', apiUrl: 'https://x.local:7125' })
    expect(lanPrinterAt('x.local:7125').apiUrl).toBe('http://x.local:7125')
  })
})
