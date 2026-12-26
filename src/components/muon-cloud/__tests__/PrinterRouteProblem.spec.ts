import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import PrinterRouteProblem from '../PrinterRouteProblem.vue'

describe('PrinterRouteProblem', () => {
  it('a failed picked route shows its line and the other routes as buttons, which only emit', async () => {
    const w = mount(PrinterRouteProblem, {
      propsData: { problem: { line: "Couldn't connect over Bluetooth.", choices: [{ id: 'cloud', label: 'Over the cloud' }, { id: 'local', label: 'On this network' }] } }
    })
    expect(w.get('[data-tid="route-problem-line"]').text()).toBe("Couldn't connect over Bluetooth.")
    await w.get('[data-tid="route-choice-cloud"]').trigger('click')
    expect(w.emitted('choose')).toEqual([['cloud']])
  })

  it('KAN-14059: "Link to your account" opens the linking of that printer, and nothing leaves the page', async () => {
    const w = mount(PrinterRouteProblem, {
      propsData: { problem: { line: 'No.', linkId: 'newt', choices: [{ id: 'link', label: 'Link to your account' }] } },
      stubs: { 'link-printer-dialog': { props: ['initialPrinterId'], template: '<div data-tid="linking">{{ initialPrinterId }}</div>' } }
    })
    await w.get('[data-tid="route-choice-link"]').trigger('click')
    expect(w.emitted('choose')).toBeUndefined()
    expect(w.vm.$data.linking).toBe(true)
    expect(w.html()).not.toContain('muon3d.local')
  })

  it('a refusal shows the access request in place of the buttons', () => {
    const w = mount(PrinterRouteProblem, { propsData: { problem: { line: 'No response.', choices: [], access: { printerId: 'newt' } } } })
    expect(w.text()).toContain("You don't have access to this printer")
    expect(w.text()).toContain('Request access')
  })

  it('shows nothing when nothing failed', () => {
    expect(mount(PrinterRouteProblem, { propsData: { problem: null } }).find('[data-tid="route-problem"]').exists()).toBe(false)
  })
})
