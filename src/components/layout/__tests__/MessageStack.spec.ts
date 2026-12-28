import { mount } from '@vue/test-utils'
import Vue from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import FlashMessage from '@/components/common/FlashMessage.vue'
import { stopState } from '@/services/control/emergency-stop'
import StopNotice from '../StopNotice.vue'
import { calledFor } from '../late'
import { EventBus } from '@/eventBus'

const source = (name: string) => readFileSync(resolve(__dirname, name), 'utf8')

afterEach(() => {
  stopState.phase = 'idle'
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

it('puts the existing stop notice first and all app messages into the same stack', () => {
  const app = source('../../../App.vue')
  const stack = app.match(/<message-stack>([\s\S]*?)<\/message-stack>/)?.[1] ?? ''
  for (const tag of ['stop-notice', 'flash-message', 'upload-progress', 'file-system-download-dialog', 'register-service-worker']) {
    expect(stack).toContain('<' + tag)
    expect(app.split('<' + tag)).toHaveLength(2)
  }
  expect(stack.indexOf('<stop-notice')).toBeLessThan(stack.indexOf('<flash-message'))
  expect(source('../StopNotice.vue')).not.toContain('position: fixed')
  expect(source('../../jobs/UploadProgress.vue')).not.toContain('position: fixed')
})

it('draws every flash tone in the bottom stack with the original role and time', async () => {
  vi.useFakeTimers()
  for (const type of ['error', 'success', 'warning', 'info']) {
    const flash = mount(FlashMessage, { propsData: { type, text: 'Saved', value: true, timeout: 100 } })
    expect(flash.get('.m3-toast').classes()).toContain('m3-toast--bottom')
    expect(flash.get('.m3-toast').attributes('role')).toBe(type === 'error' ? 'alert' : 'status')
    vi.advanceTimersByTime(99)
    expect(flash.emitted('input')).toBeUndefined()
    vi.advanceTimersByTime(1)
    expect(flash.emitted('input')).toEqual([[false]])
    flash.destroy()
  }
})

it('keeps the stop outside the scrolling messages, including while a part opens', async () => {
  vi.useFakeTimers()
  const MessageStack = (await import('../MessageStack.vue')).default
  const pending = calledFor(() => new Promise(() => {}), ['open-test-part'])
  stopState.phase = 'failed'
  const page = mount(Vue.extend({
    render (h) {
      return h('div', [
        h(MessageStack, [
          h(StopNotice, { slot: 'first' }),
          h(FlashMessage, { props: { value: true, text: 'Saved' } })
        ]),
        h(pending)
      ])
    }
  }), { attachTo: document.body })
  const stack = page.get('.message-stack')
  const more = stack.get('.message-stack__more')
  expect(stack.get('[data-tid="stop-notice"]').attributes('aria-live')).toBe('assertive')
  expect(more.find('.stop-notice').exists()).toBe(false)
  expect(more.get('.m3-toast').text()).toContain('Saved')
  EventBus.bus.$emit('open-test-part')
  await Vue.nextTick()
  await vi.advanceTimersByTimeAsync(399)
  expect(more.find('.late-opening').exists()).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  expect(more.get('.late-opening').attributes('role')).toBe('status')
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  page.destroy()
  expect(document.querySelector('.late-opening')).toBeNull()
})

it('reserves the measured space and updates it on keyboard resize, pan, card arrival and teardown', async () => {
  const MessageStack = (await import('../MessageStack.vue')).default
  const view = Object.assign(new EventTarget(), { width: 320, height: 568, offsetLeft: 0, offsetTop: 0 })
  vi.stubGlobal('visualViewport', view)
  vi.stubGlobal('innerHeight', 568)
  const root = document.documentElement
  const reserve = () => root.style.getPropertyValue('--message-space')
  const page = mount(MessageStack, { attachTo: document.body, slots: { default: '<div class="m3-toast">Saved</div>' } })
  const stack = page.element as HTMLElement
  vi.spyOn(stack, 'getBoundingClientRect').mockImplementation(() => ({
    height: 60, top: view.offsetTop + view.height - 68
  } as DOMRect))
  view.dispatchEvent(new Event('resize'))
  expect(reserve()).toBe('76px')
  view.height = 324
  view.dispatchEvent(new Event('resize'))
  expect(stack.style.getPropertyValue('--covered')).toBe('244px')
  expect(reserve()).toBe('320px')
  view.offsetTop = 64
  view.dispatchEvent(new Event('scroll'))
  expect(stack.style.getPropertyValue('--covered')).toBe('180px')
  const dots = document.createElement('button')
  dots.className = 'printer-more'
  dots.getBoundingClientRect = () => ({ left: 240, right: 284, width: 44 } as DOMRect)
  document.body.appendChild(dots)
  await Vue.nextTick()
  expect(stack.style.width).toBe('220px')
  page.destroy()
  view.dispatchEvent(new Event('resize'))
  expect(reserve()).toBe('')
  expect(root.classList.contains('has-control-messages')).toBe(false)
})

it('leaves room for the last card and releases space when the final message goes', async () => {
  const MessageStack = (await import('../MessageStack.vue')).default
  const card = document.createElement('article')
  card.className = 'hcard'
  card.innerHTML = '<button class="printer-more"></button>'
  card.getBoundingClientRect = () => ({ height: 310 } as DOMRect)
  document.body.appendChild(card)
  const page = mount(MessageStack, { attachTo: document.body, slots: { default: '<div class="m3-toast">Saved</div>' } })
  const stack = page.element as HTMLElement
  expect(stack.style.getPropertyValue('--card-height')).toBe('310px')
  stack.querySelector('.m3-toast')!.remove()
  await Vue.nextTick()
  expect(document.documentElement.style.getPropertyValue('--message-space')).toBe('')
  page.destroy()
})
