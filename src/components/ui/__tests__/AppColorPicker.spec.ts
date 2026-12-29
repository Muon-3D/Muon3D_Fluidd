import { expect, it, vi } from 'vitest'
import iro from '@jaames/iro'
import AppColorPicker from '../AppColorPicker.vue'

it('uses the picker’s own color model for RGB and white and emits both channels', () => {
  const picker = new AppColorPicker({ propsData: { value: '#336699', white: 97 } })
  const rgb = vi.fn()
  const white = vi.fn()
  picker.$on('input', rgb)
  picker.$on('update:white', white)
  try {
    expect(picker.currentPrimaryColor).toBeInstanceOf(iro.Color)
    expect(picker.currentWhiteColor).toBeInstanceOf(iro.Color)
    expect(picker.currentPrimaryColor.hexString).toBe('#336699')
    expect(picker.currentWhiteColor.red).toBe(97)
    picker.currentPrimaryColor.set('#663399')
    picker.currentWhiteColor.set('#404040')
    picker.handleSubmitPrimary()
    picker.handleSubmitWhite()
    expect(rgb).toHaveBeenCalledWith('#663399')
    expect(white).toHaveBeenCalledWith(64)
  } finally {
    picker.$destroy()
  }
})
