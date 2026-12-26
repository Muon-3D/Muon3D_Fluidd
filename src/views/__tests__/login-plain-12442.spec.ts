/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12442: a printer at a plain address that asks for a sign-in gets no password form. Anything on the network can pose
 * as it, and a browser may fill the form in by itself.
 */
import { expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import Login from '../Login.vue'

const mountLogin = (apiUrl: string) => shallowMount(Login, {
  mocks: {
    $t: (k: string) => k,
    $globals: {},
    $store: { state: { config: { apiUrl, hostConfig: {} } }, getters: { 'config/getDisplayName': 'Ferret · 80ED', 'config/getCurrentInstance': { endpointId: 'fe44' } }, dispatch: vi.fn(async () => ({})) }
  },
  stubs: { 'v-row': { template: '<div><slot /></div>' }, 'v-col': { template: '<div><slot /></div>' }, 'v-card': { template: '<div><slot /></div>' }, 'v-form': { template: '<form><slot /></form>' }, 'v-text-field': { props: ['value'], inheritAttrs: true, template: '<input>' }, 'app-btn': { template: '<button @click="$emit(\'click\')"><slot /></button>' }, 'v-alert': true, 'v-select': true, 'printer-access-request': true, 'cloud-account-dialog': true, 'link-printer-dialog': true }
})

it('says so plainly, and offers only the ways in that need no password here', () => {
  const page = mountLogin('http://192.168.137.177')
  expect(page.findAll('input')).toHaveLength(0)
  expect(page.findAll('form')).toHaveLength(0)
  expect(page.text()).toContain('Ferret asks for a sign-in')
  expect(page.text()).toContain('without encryption, so it does not ask for a password here')
  expect(page.find('printer-access-request-stub').attributes('printerid')).toBe('fe44')
  expect(page.find('[data-tid="login-plain-link"]').exists()).toBe(true)
  // KAN-14059: never a button to the printer's own address.
  expect(page.find('[data-tid="login-plain-muon-local"]').exists()).toBe(false)
})

it('a printer at its secure name still has its form', () => {
  const page = mountLogin('https://abcdefghijklmnopqrst.muonlan.net')
  expect(page.findAll('input').length).toBeGreaterThanOrEqual(2)
  expect(page.find('[data-tid="login-plain"]').exists()).toBe(false)
})
