import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import WifiEye from '@/components/widgets/wifi/WifiEye.vue'
import TypeOnPhone from '../TypeOnPhone.vue'

const K = 'abcdefghijklmnopqrstuv'
const P = 'f'.repeat(64)

const printer = vi.hoisted(() => ({ keyboard: null as unknown, texts: [] as string[] }))
vi.mock('@/services/panel-keyboard/connect', () => ({
  cloudRestored: async () => {},
  connectPrinter: async () => async (path: string, init?: RequestInit) => {
    if (path.endsWith('/state')) return new Response(JSON.stringify({ result: { keyboard: printer.keyboard } }))
    if (path.endsWith('/keyboard_text')) printer.texts.push(JSON.parse(String(init?.body)).text)
    return new Response(JSON.stringify({ result: { ok: true } }))
  }
}))

const kb = { k: K, kind: 'password', label: 'Password', title: 'Join', min_len: 1, max_len: 20, length: 0 }
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }
const hide = (hidden: boolean) => Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })

const mount = async () => {
  const w = shallowMount(TypeOnPhone, {
    mocks: { $t: (k: string) => k, $route: { query: { p: P, k: K } } },
    stubs: { WifiEye, SetupStepCard: { template: '<div><slot /></div>' } }
  })
  await flush()
  await vi.advanceTimersByTimeAsync(0)
  return w
}

describe('TypeOnPhone', () => {
  beforeEach(() => { vi.useFakeTimers(); printer.keyboard = kb; printer.texts = [] })
  afterEach(() => { vi.useRealTimers(); hide(false) })

  it('names the eye for its current action', async () => {
    const w = await mount()
    const eye = w.get('[data-tid=type-eye]')
    const name = () => eye.attributes('aria-label') ?? eye.text()
    expect(name()).toBe('app.muon.type.show')
    await eye.trigger('click')
    expect(name()).toBe('app.muon.type.hide')
    await eye.trigger('click')
    expect(name()).toBe('app.muon.type.show')
    w.destroy()
  })

  it('uses a neutral masked input, labels both states and empties it before page caching', async () => {
    const w = await mount()
    const input = w.get('[data-tid=type-input]')
    expect(w.get('label').text()).toBe('Wi-Fi key')
    expect(input.attributes()).toMatchObject({
      type: 'password',
      inputmode: 'text',
      autocapitalize: 'none',
      autocorrect: 'off',
      spellcheck: 'false',
      'aria-label': 'Wi-Fi key, hidden'
    })
    expect(input.attributes('name')).toBeUndefined()
    await input.setValue('correct horse')
    await w.get('button.muon-type__eye').trigger('click')
    expect(input.attributes('aria-label')).toBe('Wi-Fi key, shown')
    window.dispatchEvent(new Event('pagehide'))
    expect((input.element as HTMLInputElement).value).toBe('')
    expect(w.vm.text).toBe('')
    await vi.advanceTimersByTimeAsync(500)
    expect(printer.texts).toEqual([])
    w.destroy()
  })

  it.each([{ isComposing: true }, { keyCode: 229 }])('leaves Enter to the input method for %j', async options => {
    const w = await mount()
    await w.get('input').setValue('correct horse')
    const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, ...options })
    w.get('input').element.dispatchEvent(event)
    await vi.advanceTimersByTimeAsync(0)
    expect(event.defaultPrevented).toBe(false)
    expect(printer.texts).toEqual([])
    w.destroy()
  })

  it('keeps panel passwords outside account forms and sends on Enter', async () => {
    const w = await mount()
    const field = w.get('input')
    expect(field.attributes('autocomplete')).toBe('off')
    expect(field.element.closest('form')).toBeNull()
    await field.setValue('correct horse')
    await field.trigger('keydown.enter')
    await vi.advanceTimersByTimeAsync(0)
    expect(printer.texts).toEqual(['correct horse'])
    expect((w.vm as any).sent).toBe(true)
    w.destroy()
  })

  it('re-sends what was typed when the page becomes visible again, and not before', async () => {
    const w = await mount()
    const vm = w.vm as any
    expect(vm.open).toBe(true)
    vm.text = 'hunter2'
    await w.get('button.muon-type__eye').trigger('click')
    expect(w.get('input').attributes('type')).toBe('text')
    hide(true)
    document.dispatchEvent(new Event('visibilitychange'))
    await w.vm.$nextTick()
    expect(w.get('input').attributes('type')).toBe('password')
    await vi.advanceTimersByTimeAsync(500)
    expect(printer.texts).toEqual([])
    hide(false)
    vm.onVisibility()
    await vi.advanceTimersByTimeAsync(300)
    expect(printer.texts).toEqual(['hunter2'])
    w.destroy()
  })

  it('sends nothing on return when the field is empty or the keyboard is closed', async () => {
    const w = await mount()
    const vm = w.vm as any
    hide(false)
    vm.onVisibility()
    await vi.advanceTimersByTimeAsync(300)
    expect(printer.texts).toEqual([])
    vm.text = 'abc'
    printer.keyboard = null
    await vm.poll()
    expect(vm.open).toBe(false)
    vm.onVisibility()
    await vi.advanceTimersByTimeAsync(300)
    expect(printer.texts).toEqual([])
    w.destroy()
  })

  it('empties and locks the field when the printer closes the keyboard', async () => {
    const w = await mount()
    const vm = w.vm as any
    vm.text = 'secret'
    vm.reveal = true
    printer.keyboard = null
    await vm.poll()
    expect(vm.open).toBe(false)
    expect(vm.text).toBe('')
    expect(vm.reveal).toBe(false)
    w.destroy()
  })

  it('clamps to max_len without an input maxlength attribute', async () => {
    const w = await mount()
    const vm = w.vm as any
    vm.text = 'x'.repeat(40)
    vm.onInput()
    expect(vm.text).toHaveLength(20)
    w.destroy()
  })
})
