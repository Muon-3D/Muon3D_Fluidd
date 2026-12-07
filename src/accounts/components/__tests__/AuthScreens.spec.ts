import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { expect, it, vi } from 'vitest'
import AuthScreens from '../AuthScreens.vue'

it('popstate restores previous and forward screens with the matching direction', async () => {
  const wrapper = mount(AuthScreens as unknown as ComponentOptions<Vue>, { propsData: { initialScreen: 'choose' } })
  const vm = wrapper.vm as unknown as InstanceType<typeof AuthScreens>
  const choose = window.history.state
  try {
    vm.show('password')
    await vm.$nextTick()
    const password = window.history.state
    expect(vm.screen).toBe('password')
    expect(vm.direction).toBe('forward')

    window.dispatchEvent(new PopStateEvent('popstate', { state: choose }))
    await vm.$nextTick()
    expect(vm.screen).toBe('choose')
    expect(vm.direction).toBe('back')

    window.dispatchEvent(new PopStateEvent('popstate', { state: password }))
    await vm.$nextTick()
    expect(vm.screen).toBe('password')
    expect(vm.direction).toBe('forward')
  } finally {
    wrapper.destroy()
    window.history.replaceState(choose, '')
  }
})

it('back calls history.back when pushed by us and show otherwise', async () => {
  const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {})
  const wrapper = mount(AuthScreens as unknown as ComponentOptions<Vue>, { propsData: { initialScreen: 'forgot' } })
  const vm = wrapper.vm as unknown as InstanceType<typeof AuthScreens>
  const initial = window.history.state
  try {
    vm.back('choose')
    await vm.$nextTick()
    expect(backSpy).not.toHaveBeenCalled()
    expect(vm.screen).toBe('choose')
    expect(vm.direction).toBe('back')

    vm.show('password')
    await vm.$nextTick()
    vm.back('choose')
    expect(backSpy).toHaveBeenCalledTimes(1)
  } finally {
    backSpy.mockRestore()
    wrapper.destroy()
    window.history.replaceState(initial, '')
  }
})

it('keeps focus when the user has already entered the new screen', () => {
  const wrapper = mount(AuthScreens as unknown as ComponentOptions<Vue>, { propsData: { initialScreen: 'code' } })
  const vm = wrapper.vm as unknown as InstanceType<typeof AuthScreens>
  const screen = document.createElement('div')
  const heading = document.createElement('h1')
  const input = document.createElement('input')
  screen.append(heading, input)
  document.body.append(screen)
  try {
    input.focus()
    vm.focusScreen(screen)
    expect(document.activeElement).toBe(input)
  } finally {
    screen.remove()
    wrapper.destroy()
  }
})
