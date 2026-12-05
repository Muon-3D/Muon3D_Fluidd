import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import AuthScreens from '../AuthScreens.vue'

it('popstate restores the previous screen with the back transition', async () => {
  const wrapper = mount(AuthScreens, { propsData: { initialScreen: 'choose' } })
  const choose = window.history.state
  try {
    wrapper.vm.show('password')
    await wrapper.vm.$nextTick()
    expect(wrapper.vm.screen).toBe('password')
    expect(wrapper.vm.direction).toBe('forward')
    window.dispatchEvent(new PopStateEvent('popstate', { state: choose }))
    await wrapper.vm.$nextTick()
    expect(wrapper.vm.screen).toBe('choose')
    expect(wrapper.vm.direction).toBe('back')
  } finally {
    wrapper.destroy()
    window.history.replaceState(choose, '')
  }
})
