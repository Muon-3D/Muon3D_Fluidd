import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import type { CreateElement } from 'vue'
import { Component, Mixins } from 'vue-property-decorator'
import CameraMixin from '../camera'

@Component
class CameraHost extends Mixins(CameraMixin) {
  render (h: CreateElement) {
    return h('img', { ref: 'streamingElement', style: this.cameraStyle })
  }
}

it('builds a complete rotation transform for the camera style', () => {
  const wrapper = mount(CameraHost, {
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
