import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LinkPrinterDialog from '../LinkPrinterDialog.vue'
import { discoveryState } from '@/services/muon-cloud/discovery'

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
})
