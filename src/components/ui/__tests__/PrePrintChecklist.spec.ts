import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import PrePrintChecklist from '../PrePrintChecklist.vue'
import { emptyPreprintTicks, type PreprintKey } from '@/services/jobs/preprint'

function renderChecklist (props: Record<string, unknown> = {}) {
  return mount(PrePrintChecklist, {
    propsData: {
      value: emptyPreprintTicks(),
      wants: 'PETG',
      loaded: { loaded: true, name: 'PETG', colour: '#8B8F94' },
      ...props
    }
  })
}

const tid = (wrapper: ReturnType<typeof renderChecklist>, id: string) => wrapper.find(`[data-tid="${id}"]`)

describe('PrePrintChecklist', () => {
  it('renders the three rows in order with exact copy and accessible material question', () => {
    const wrapper = renderChecklist()
    const rows = wrapper.findAll('.pp-row')
    expect(rows.length).toBe(3)
    expect(rows.at(0).attributes('data-tid')).toBe('preprint-plate')
    expect(rows.at(0).text()).toContain('Plate clear')
    expect(rows.at(0).text()).toContain('Nothing from the last print is left on the plate.')

    expect(rows.at(1).attributes('data-tid')).toBe('preprint-material')
    expect(rows.at(1).text()).toContain('Correct material loaded')
    expect(rows.at(1).text()).toContain('Check the spool in the printer is the one this file was sliced for.')
    expect(tid(wrapper, 'preprint-material-loaded').text()).toContain('Loaded now')
    expect(tid(wrapper, 'preprint-material-loaded').text()).toContain('PETG · grey')
    expect(tid(wrapper, 'preprint-material-match').text()).toContain('Matches')
    expect(tid(wrapper, 'preprint-material-wants').text()).toContain('The file wants')
    expect(tid(wrapper, 'preprint-material-wants').text()).toContain('PETG · any colour')

    const matInput = rows.at(1).find('input[type="checkbox"]')
    const descId = matInput.attributes('aria-describedby')
    expect(descId).toBeTruthy()
    expect(wrapper.find(`#${descId}`).text()).toBe('Is PETG loaded?')

    expect(rows.at(2).attributes('data-tid')).toBe('preprint-clean')
    expect(rows.at(2).text()).toContain('Plate clean')
    expect(rows.at(2).text()).toContain('No dust, oil or glue. Wipe it with isopropyl alcohol if you are unsure.')

    expect(tid(wrapper, 'preprint-count').text()).toBe('0 of 3 checked')
    expect(tid(wrapper, 'preprint-all').attributes('aria-checked')).toBe('false')
    expect(tid(wrapper, 'preprint-all').text()).toBe('Confirm all')
    wrapper.destroy()
  })

  it('emits input when an individual row checkbox changes', async () => {
    const wrapper = renderChecklist()
    await tid(wrapper, 'preprint-plate').find('input[type="checkbox"]').setChecked(true)
    expect(wrapper.emitted('input')).toEqual([[{ plate: true, material: false, clean: false }]])
    wrapper.destroy()
  })

  it('reflects tri-state Confirm all across false, mixed and true and toggles all', async () => {
    const wrapper = renderChecklist()
    const all = tid(wrapper, 'preprint-all')

    // false -> ticks all
    expect(all.attributes('aria-checked')).toBe('false')
    expect(all.text()).toBe('Confirm all')
    await all.trigger('click')
    expect(wrapper.emitted('input')?.[0]).toEqual([{ plate: true, material: true, clean: true }])

    // mixed -> ticks all
    const mixed: Record<PreprintKey, boolean> = { plate: true, material: false, clean: true }
    await wrapper.setProps({ value: mixed })
    expect(tid(wrapper, 'preprint-count').text()).toBe('2 of 3 checked')
    expect(all.attributes('aria-checked')).toBe('mixed')
    expect(all.text()).toBe('Confirm all')
    // 2.12b: a dash for "some", not a tick.
    expect(all.classes()).toContain('pp-all--mixed')
    expect(all.classes()).not.toContain('pp-all--on')
    await all.trigger('click')
    expect(wrapper.emitted('input')?.[1]).toEqual([{ plate: true, material: true, clean: true }])

    // true -> unticks all
    await wrapper.setProps({ value: { plate: true, material: true, clean: true } })
    expect(tid(wrapper, 'preprint-count').text()).toBe('3 of 3 checked')
    expect(all.attributes('aria-checked')).toBe('true')
    expect(all.text()).toBe('All confirmed')
    await all.trigger('click')
    expect(wrapper.emitted('input')?.[2]).toEqual([{ plate: false, material: false, clean: false }])
    wrapper.destroy()
  })

  it('shows mismatch, none and unknown wording correctly', async () => {
    const wrapper = renderChecklist({
      wants: 'PETG',
      loaded: { loaded: true, name: 'PLA', colour: null }
    })
    expect(tid(wrapper, 'preprint-material-loaded').text()).toContain('PLA')
    expect(tid(wrapper, 'preprint-material-match').text()).toContain("Doesn't match")

    await wrapper.setProps({ loaded: { loaded: false, name: null, colour: null } })
    expect(tid(wrapper, 'preprint-material-loaded').text()).toContain('Nothing loaded')
    expect(tid(wrapper, 'preprint-material-match').text()).toContain('Load it first')

    await wrapper.setProps({ wants: null, loaded: { loaded: true, name: null, colour: null } })
    expect(tid(wrapper, 'preprint-material-loaded').text()).toContain('Not set')
    expect(tid(wrapper, 'preprint-material-match').text()).toContain('Check by eye')
    expect(tid(wrapper, 'preprint-material-wants').text()).toContain('Not in the file')
    const descId = tid(wrapper, 'preprint-material').find('input').attributes('aria-describedby')
    expect(wrapper.find(`#${descId}`).text()).toBe('Is the right material loaded?')
    wrapper.destroy()
  })

  it('shows a colour dot on Loaded now and on The file wants when there is a colour (2.12a)', () => {
    const w = renderChecklist({ wantsColour: '#E8A53B' })
    expect(tid(w, 'preprint-loaded-dot').attributes('style')).toContain('background')
    expect(tid(w, 'preprint-wants-dot').exists()).toBe(true)
    expect(tid(w, 'preprint-material-wants').text()).not.toContain('any colour')
    w.destroy()
  })

  it('the dots are images with a colour name for screen readers, and there is no wants dot beside "Not in the file"', () => {
    const w = renderChecklist({ wantsColour: '#E8A53B', loaded: { loaded: true, name: 'PETG', colour: '#8B8F94' } })
    expect(tid(w, 'preprint-loaded-dot').attributes('role')).toBe('img')
    expect(tid(w, 'preprint-loaded-dot').attributes('aria-label')).toBe('Grey')
    expect(tid(w, 'preprint-wants-dot').attributes('aria-label')).toBe('Custom colour'.replace('Custom colour', '#E8A53B'))
    w.destroy()
    const none = renderChecklist({ wants: null, wantsColour: '#E8A53B' })
    expect(tid(none, 'preprint-wants-dot').exists()).toBe(false)
    expect(tid(none, 'preprint-material-wants').text()).toContain('Not in the file')
    none.destroy()
  })

  it('no dots when no colour is known, and none on Loaded now when nothing is loaded', () => {
    const none = renderChecklist({ loaded: { loaded: true, name: 'PETG', colour: null } })
    expect(tid(none, 'preprint-loaded-dot').exists()).toBe(false)
    expect(tid(none, 'preprint-wants-dot').exists()).toBe(false)
    none.destroy()
    const empty = renderChecklist({ loaded: { loaded: false, name: null, colour: '#8B8F94' } })
    expect(tid(empty, 'preprint-loaded-dot').exists()).toBe(false)
    expect(tid(empty, 'preprint-material-loaded').text()).toContain('Nothing loaded')
    empty.destroy()
  })

  it('announces the count politely, and Confirm all is a real checkbox (2.12b, 2.12c)', () => {
    const w = renderChecklist()
    const count = tid(w, 'preprint-count')
    expect(count.attributes('role')).toBe('status')
    expect(count.attributes('aria-live')).toBe('polite')
    expect(tid(w, 'preprint-all').attributes('role')).toBe('checkbox')
    w.destroy()
  })
})
