import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import VueI18n from 'vue-i18n'
import Vue from 'vue'
import messages from '@/locales/en.yaml'
import M3Confirm, { CLOSE_MS } from '../M3Confirm.vue'

Vue.use(VueI18n)

const i18n = new VueI18n({ locale: 'en', messages: { en: messages } })

/** Vuetify's dialog as a plain element. */
const stubs = {
  'v-dialog': { props: ['value'], template: '<div v-if="value" class="dialog"><slot /></div>' }
}

function ask (props: Record<string, unknown> = {}) {
  return mount(M3Confirm, {
    propsData: { message: 'It goes from Walnut. This can\'t be undone.', ...props },
    stubs,
    i18n,
    attachTo: document.body
  })
}

const tid = (wrapper: ReturnType<typeof ask>, id: string) => wrapper.find(`[data-tid="${id}"]`)

describe('M3Confirm', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('asks the question, says what happens, and labels the buttons with what they do', () => {
    const wrapper = ask({ title: 'Delete Benchy?', buttonTrueText: 'Delete', buttonFalseText: 'Keep it', danger: true })
    expect(wrapper.find('.m3-dlg__title').text()).toBe('Delete Benchy?')
    expect(tid(wrapper, 'confirm-message').text()).toBe('It goes from Walnut. This can\'t be undone.')
    expect(tid(wrapper, 'confirm-ok').text()).toBe('Delete')
    expect(tid(wrapper, 'confirm-ok').classes()).toContain('cbtn--danger')
    expect(tid(wrapper, 'confirm-cancel').text()).toBe('Keep it')
    wrapper.destroy()
  })

  it('shows the plate-clear notice inline only when the caller passes it (CT-14)', () => {
    const without = ask({ title: 'Print Benchy?', buttonTrueText: 'Print now' })
    expect(tid(without, 'plate-clear-notice').exists()).toBe(false)
    without.destroy()
    const wrapper = ask({ title: 'Print Benchy?', buttonTrueText: 'Print now', plateNotice: { managed: false } })
    expect(tid(wrapper, 'plate-clear-notice').text()).toContain('Clear the plate before the next print.')
    expect(tid(wrapper, 'plate-clear-btn').text()).toBe('The plate is clear')
    wrapper.destroy()
  })

  it('says Continue and Cancel when a caller names no buttons, and its button is the accent one', () => {
    const wrapper = ask()
    expect(tid(wrapper, 'confirm-ok').text()).toBe('Continue')
    expect(tid(wrapper, 'confirm-ok').classes()).toContain('cbtn--primary')
    expect(tid(wrapper, 'confirm-cancel').text()).toBe('Cancel')
    wrapper.destroy()
  })

  it('shows the message as text, never HTML', () => {
    const wrapper = ask({ message: 'Delete <img src=x onerror=alert(1)>.gcode?' })
    expect(wrapper.find('img').exists()).toBe(false)
    expect(tid(wrapper, 'confirm-message').text()).toBe('Delete <img src=x onerror=alert(1)>.gcode?')
    wrapper.destroy()
  })

  it('answers yes once it has closed, and only once', async () => {
    const wrapper = ask({ buttonTrueText: 'Delete' })
    await tid(wrapper, 'confirm-ok').trigger('click')
    // A second answer while it closes (Esc, a click outside) changes nothing.
    ;(wrapper.vm as any).choose(false)
    expect(wrapper.emitted('result')).toBeUndefined()
    vi.advanceTimersByTime(CLOSE_MS)
    expect(wrapper.emitted('result')).toEqual([[true]])
    wrapper.destroy()
  })

  it.each([
    ['Cancel', (w: ReturnType<typeof ask>) => tid(w, 'confirm-cancel').trigger('click')],
    ['its ✕', (w: ReturnType<typeof ask>) => tid(w, 'm3-dlg-close').trigger('click')],
    ['Esc or a click outside', (w: ReturnType<typeof ask>) => { w.findComponent({ name: 'M3Dialog' }).vm.$emit('close') }]
  ])('%s answers no', async (_how, close) => {
    const wrapper = ask()
    await close(wrapper)
    vi.advanceTimersByTime(CLOSE_MS)
    expect(wrapper.emitted('result')).toEqual([[false]])
    wrapper.destroy()
  })

  it('starts with the focus on the question, not on a button', async () => {
    const wrapper = ask({ title: 'Stop the printer now?' })
    await wrapper.vm.$nextTick()
    expect(document.activeElement?.classList.contains('m3-dlg__title')).toBe(true)
    wrapper.destroy()
  })

  it('with the plate check, keeps its button off until the plate is ticked clear', async () => {
    const wrapper = ask({ title: 'Print Benchy on Walnut?', buttonTrueText: 'Print now', plateCheck: true })
    const ok = tid(wrapper, 'confirm-ok')
    expect(wrapper.text()).toContain('The M1 prints upside down onto its plate')
    expect(ok.attributes('disabled')).toBe('disabled')
    ;(wrapper.vm as any).choose(true)
    vi.advanceTimersByTime(CLOSE_MS)
    expect(wrapper.emitted('result')).toBeUndefined()
    await wrapper.find('input[type="checkbox"]').setChecked(true)
    expect(ok.attributes('disabled')).toBeUndefined()
    await ok.trigger('click')
    vi.advanceTimersByTime(CLOSE_MS)
    expect(wrapper.emitted('result')).toEqual([[true]])
    wrapper.destroy()
  })

  it('without the plate check, never shows it', () => {
    const wrapper = ask()
    expect(wrapper.find('input[type="checkbox"]').exists()).toBe(false)
    wrapper.destroy()
  })

  it('offers Film it on a print the printer can film, and sets it only when the switch changed and the answer is yes', async () => {
    const set = vi.fn()
    const wrapper = ask({ film: { on: false, line: 'Each layer', set } })
    expect(tid(wrapper, 'confirm-film').text()).toContain('Film it')
    expect(tid(wrapper, 'confirm-film').text()).toContain('Each layer')
    const sw = tid(wrapper, 'confirm-film-switch')
    expect(sw.attributes('aria-checked')).toBe('false')
    await sw.trigger('click')
    expect(sw.attributes('aria-checked')).toBe('true')
    await tid(wrapper, 'confirm-ok').trigger('click')
    vi.advanceTimersByTime(CLOSE_MS)
    expect(set).toHaveBeenCalledWith(true)
    wrapper.destroy()

    const untouched = vi.fn()
    const again = ask({ film: { on: true, line: 'Each layer', set: untouched } })
    expect(tid(again, 'confirm-film-switch').attributes('aria-checked')).toBe('true')
    await tid(again, 'confirm-ok').trigger('click')
    vi.advanceTimersByTime(CLOSE_MS)
    expect(untouched).not.toHaveBeenCalled()
    again.destroy()

    const cancelled = vi.fn()
    const no = ask({ film: { on: false, line: 'Each layer', set: cancelled } })
    await tid(no, 'confirm-film-switch').trigger('click')
    await tid(no, 'confirm-cancel').trigger('click')
    vi.advanceTimersByTime(CLOSE_MS)
    expect(cancelled).not.toHaveBeenCalled()
    no.destroy()
  })

  it('without film, shows no Film it row', () => {
    const wrapper = ask()
    expect(tid(wrapper, 'confirm-film').exists()).toBe(false)
    wrapper.destroy()
  })

  it('with preprint, renders the checklist header, summary line, hint and keeps Start print off until all three are ticked', async () => {
    const preprint = {
      printer: 'Boxwood',
      file: 'Spring clip v2.gcode',
      estimate: 'about 45 min',
      wants: 'PETG',
      loaded: { loaded: true, name: 'PETG', colour: '#8B8F94' }
    }
    const wrapper = ask({ message: '', buttonTrueText: 'Start print', width: 620, preprint })
    expect(wrapper.find('.m3-dlg__eyebrow').text()).toBe('Before you print')
    expect(wrapper.find('.m3-dlg__title').text()).toBe('Check Boxwood, then start')
    expect(tid(wrapper, 'confirm-message').text()).toBe('Spring clip v2.gcode · about 45 min · PETG')
    expect(tid(wrapper, 'preprint-count').text()).toBe('0 of 3 checked')
    expect(tid(wrapper, 'preprint-hint').text()).toBe('Start print turns on when all three are ticked.')
    expect(tid(wrapper, 'confirm-plate').exists()).toBe(false)

    const ok = tid(wrapper, 'confirm-ok')
    expect(ok.text()).toBe('Start print')
    expect(ok.attributes('disabled')).toBe('disabled')
    // The disabled Start print says why: it points at the hint beside it.
    expect(ok.attributes('aria-describedby')).toBe(tid(wrapper, 'preprint-hint').attributes('id'))

    // Refuses choose(true) while unticked.
    ;(wrapper.vm as any).choose(true)
    vi.advanceTimersByTime(CLOSE_MS)
    expect(wrapper.emitted('result')).toBeUndefined()

    // Ticking two of three keeps Start print off.
    await tid(wrapper, 'preprint-plate').find('input').setChecked(true)
    await tid(wrapper, 'preprint-clean').find('input').setChecked(true)
    expect(tid(wrapper, 'preprint-count').text()).toBe('2 of 3 checked')
    expect(tid(wrapper, 'preprint-all').attributes('aria-checked')).toBe('mixed')
    expect(ok.attributes('disabled')).toBe('disabled')

    // Ticking the third turns Start print on and updates the hint.
    await tid(wrapper, 'preprint-material').find('input').setChecked(true)
    expect(tid(wrapper, 'preprint-count').text()).toBe('3 of 3 checked')
    expect(tid(wrapper, 'preprint-all').attributes('aria-checked')).toBe('true')
    expect(tid(wrapper, 'preprint-hint').text()).toBe('All three are ticked. You are good to go.')
    expect(ok.attributes('disabled')).toBeUndefined()
    expect(ok.attributes('aria-describedby')).toBeUndefined()

    await ok.trigger('click')
    vi.advanceTimersByTime(CLOSE_MS)
    expect(wrapper.emitted('result')).toEqual([[true]])
    wrapper.destroy()
  })

  it('with preprint, omits null parts of the message line and wins over plateCheck', () => {
    const wrapper = ask({
      message: '',
      buttonTrueText: 'Start print',
      plateCheck: true,
      plateNotice: { managed: false },
      preprint: {
        printer: 'Walnut',
        file: 'benchy.gcode',
        estimate: null,
        wants: null,
        loaded: { loaded: false, name: null, colour: null }
      }
    })
    expect(tid(wrapper, 'confirm-message').text()).toBe('benchy.gcode')
    expect(tid(wrapper, 'confirm-plate').exists()).toBe(false)
    expect(tid(wrapper, 'preprint-checklist').exists()).toBe(true)
    expect(tid(wrapper, 'plate-clear-notice').exists()).toBe(true)
    wrapper.destroy()
  })
})
