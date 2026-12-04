import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import FrameIcon from '../FrameIcon.vue'

const E05_GLYPHS = [
  'bt',
  'wifi',
  'cloud',
  'shared',
  'pause',
  'play',
  'open',
  'edit',
  'move',
  'info',
  'trash',
  'leave',
  'file',
  'addr',
  'newp',
  'pin',
  'power',
  'near',
  'lock',
  'radar'
] as const

describe('FrameIcon', () => {
  it('E05 glyphs exist', () => {
    for (const name of E05_GLYPHS) {
      const wrapper = mount(FrameIcon, { propsData: { name } })
      const shapes = wrapper.findAll('path, circle, rect')
      expect(shapes.length, `glyph "${name}" should render at least one SVG shape`).toBeGreaterThan(0)
    }
  })
})
