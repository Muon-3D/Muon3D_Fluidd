import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import CameraMixin from '../camera'

it('builds a complete rotation transform for the camera style', () => {
  const Host = CameraMixin.extend({
    render (h) {
      return h('img', { ref: 'streamingElement', style: this.cameraStyle })
    }
  })
  const wrapper = mount(Host, {
    propsData: { camera: { rotation: 90, flip_horizontal: false, flip_vertical: false } }
  })

  try {
    Object.defineProperties(wrapper.element, {
      clientWidth: { value: 640 },
      clientHeight: { value: 480 }
    })
    expect(wrapper.vm.createTransform()).toBe('scaleX(0.75) scaleY(0.75) rotate(90deg)')
  } finally {
    wrapper.destroy()
  }
})
