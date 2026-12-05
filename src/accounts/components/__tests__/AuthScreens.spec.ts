import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { expect, it } from 'vitest'
import AuthScreens from '../AuthScreens.vue'

it('popstate restores the previous screen with the back transition', async () => {
  const wrapper = mount(AuthScreens as unknown as ComponentOptions<Vue>, { propsData: { initialScreen: 'choose' } })
  const vm = wrapper.vm as unknown as InstanceType<typeof AuthScreens>
  const choose = window.history.state
  try {
    vm.show('password')
    await vm.$nextTick()
    expect(vm.screen).toBe('password')
    expect(vm.direction).toBe('forward')
    window.dispatchEvent(new PopStateEvent('popstate', { state: choose }))
    await vm.$nextTick()
    expect(vm.screen).toBe('choose')
    expect(vm.direction).toBe('back')
  } finally {
    wrapper.destroy()
    window.history.replaceState(choose, '')
  }
})
