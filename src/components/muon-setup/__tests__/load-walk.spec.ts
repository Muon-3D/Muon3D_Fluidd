import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import i18n from '@/plugins/i18n'
import * as decoration from '@/util/decoration'
import { resetSetupState, setupState } from '@/services/muon-setup/state'
import networkPhone from '@/services/muon-setup/__tests__/fixtures/state.02-network-phone-driver.json'
import SetupWifiSteps from '../SetupWifiSteps.vue'
import SetupFrame from '../SetupFrame.vue'
import { loadWalk } from '../load-walk'

afterEach(() => {
  resetSetupState()
  vi.restoreAllMocks()
})

it('retries a missing step in place without repeating printer requests', async () => {
  const load = vi.spyOn(decoration, 'loadDecoration').mockRejectedValueOnce(new Error('offline'))
  setupState.local.clientId = networkPhone.driver.client_id
  setupState.state = JSON.parse(JSON.stringify(networkPhone))
  const client = { options: vi.fn(), networks: vi.fn(async () => null), claimDriver: vi.fn(), post: vi.fn() }
  const page = mount(SetupWifiSteps, {
    propsData: { client },
    stubs: { SetupStage: true, VIcon: true, VProgressCircular: true },
    mocks: { $t: String }
  })
  try {
    await loadWalk()
    await page.vm.$nextTick()
    expect(load).toHaveBeenCalledOnce()
    expect(page.get('[role=alert]').text()).toContain("Couldn't load")
    await page.get('.setup-primary button').trigger('click')
    await loadWalk()
    await page.vm.$nextTick()
    expect(page.get('h1').text()).toContain('wifi.title')
    expect(client.options).toHaveBeenCalledOnce()
    expect(client.networks).toHaveBeenCalledOnce()
    expect(client.claimDriver).not.toHaveBeenCalled()
    expect(client.post).not.toHaveBeenCalled()
  } finally {
    page.destroy()
  }
})

it('retries a missing stage without replacing the field', async () => {
  await loadWalk()
  vi.spyOn(decoration, 'loadDecoration').mockRejectedValueOnce(new Error('offline'))
  const frame = mount(SetupFrame, {
    propsData: { view: 'pass' }, slots: { body: '<input>' }, i18n
  })
  try {
    const input = frame.get('input')
    await input.setValue('draft')
    await vi.dynamicImportSettled()
    await frame.get('[role=alert] button').trigger('click')
    await vi.dynamicImportSettled()
    expect(frame.find('.setup-stage').exists()).toBe(true)
    expect(frame.get('input').element).toBe(input.element)
    expect((input.element as HTMLInputElement).value).toBe('draft')
  } finally {
    frame.destroy()
  }
})
