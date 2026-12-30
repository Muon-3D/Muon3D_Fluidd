import { mount, type Wrapper } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import CodeBoxes from '../CodeBoxes.vue'

let wrapper: Wrapper<Vue>
type InputWrapper = Wrapper<Vue> & { element: HTMLInputElement }
let boxes: InputWrapper[]

beforeEach(() => {
  wrapper = mount(CodeBoxes as unknown as ComponentOptions<Vue>, { attachTo: document.body })
  boxes = wrapper.findAll('input').wrappers as InputWrapper[]
})

afterEach(() => wrapper.destroy())

describe('CodeBoxes', () => {
  it('auto-advances and completes once', async () => {
    expect(wrapper.get('[role="group"]').attributes('aria-label')).toBe('6-digit code')
    expect(boxes.map(box => box.attributes('autocomplete'))).toEqual(['one-time-code', 'off', 'off', 'off', 'off', 'off'])
    boxes[0].element.focus()
    for (const [index, box] of boxes.entries()) {
      expect(document.activeElement).toBe(box.element)
      await box.setValue(String(index + 1))
    }
    await boxes[5].trigger('input')
    expect(wrapper.emitted('complete')).toEqual([['123456']])
    await wrapper.setProps({ loading: true })
    expect(boxes.every(box => box.element.readOnly)).toBe(true)
  })

  it('ignores non-digits', async () => {
    boxes[0].element.focus()
    await boxes[0].setValue('a')
    expect(boxes[0].element.value).toBe('')
    expect(document.activeElement).toBe(boxes[0].element)
    expect(wrapper.emitted('complete')).toBeUndefined()
  })

  it('limits the first box to one typed digit while accepting a whole code pasted there', async () => {
    expect(boxes[0].element.maxLength).toBe(6)
    expect(boxes.slice(1).every(box => box.element.maxLength === 1)).toBe(true)
    await boxes[0].setValue('12')
    expect(boxes[0].element.value).toBe('2')
    boxes[0].element.focus()
    await boxes[0].trigger('paste', { clipboardData: { getData: () => '123456' } })
    expect(boxes.map(box => box.element.value)).toEqual(['1', '2', '3', '4', '5', '6'])
    expect(wrapper.emitted('complete')).toEqual([['123456']])
  })

  it('paste fills and completes', async () => {
    boxes[2].element.focus()
    await boxes[2].trigger('paste', { clipboardData: { getData: () => 'a7b8' } })
    expect(boxes.map(box => box.element.value)).toEqual(['', '', '7', '8', '', ''])
    expect(document.activeElement).toBe(boxes[4].element)
    await boxes[4].trigger('paste', { clipboardData: { getData: () => 'a1b2c3d4e5f6' } })
    expect(boxes.map(box => box.element.value).join('')).toBe('123456')
    expect(wrapper.emitted('complete')).toEqual([['123456']])
  })

  it('backspace moves back', async () => {
    await boxes[0].setValue('1')
    await boxes[1].trigger('keydown', { key: 'Backspace' })
    expect(document.activeElement).toBe(boxes[0].element)
    expect(boxes[0].element.value).toBe('')
  })

  it('arrow, home and end keys', async () => {
    boxes[2].element.focus()
    await boxes[2].trigger('keydown', { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(boxes[1].element)
    await boxes[1].trigger('keydown', { key: 'ArrowRight' })
    expect(document.activeElement).toBe(boxes[2].element)
    await boxes[2].trigger('keydown', { key: 'End' })
    expect(document.activeElement).toBe(boxes[5].element)
    await boxes[5].trigger('keydown', { key: 'Home' })
    expect(document.activeElement).toBe(boxes[0].element)
  })

  it('error clears and focuses box 1', async () => {
    await boxes[0].setValue('1')
    await wrapper.setProps({ error: 'Enter a valid code.' })
    expect(boxes.every(box => box.element.value === '')).toBe(true)
    expect(document.activeElement).toBe(boxes[0].element)
    expect(wrapper.get('[role="alert"]').text()).toBe('Enter a valid code.')
  })

  it('clears all digits and refocuses after each rejection with the same message', async () => {
    await wrapper.setProps({ rejectionCount: 0 })
    for (const rejectionCount of [1, 2]) {
      for (const [index, box] of boxes.entries()) {
        await box.setValue(String(index + 1))
      }
      expect(document.activeElement).toBe(boxes[5].element)
      await wrapper.setProps({ error: 'Enter a valid code.', rejectionCount })
      expect(boxes.map(box => box.element.value)).toEqual(['', '', '', '', '', ''])
      expect(document.activeElement).toBe(boxes[0].element)
    }
    expect(wrapper.emitted('complete')).toEqual([['123456'], ['123456']])
  })

  it('describes all invalid inputs with the error from their own instance', async () => {
    const error = 'Enter a valid code.'
    const other = mount(CodeBoxes as unknown as ComponentOptions<Vue>, { propsData: { error } })
    try {
      await wrapper.setProps({ error })
      const id = wrapper.get('[role="alert"]').attributes('id')
      const otherId = other.get('[role="alert"]').attributes('id')
      expect(id).toBeTruthy()
      expect(otherId).toBeTruthy()
      expect(otherId).not.toBe(id)
      for (const box of boxes) {
        expect(box.attributes('aria-invalid')).toBe('true')
        expect(box.attributes('aria-describedby')).toBe(id)
      }

      await wrapper.setProps({ error: '' })
      expect(wrapper.find('[role="alert"]').exists()).toBe(false)
      for (const box of boxes) {
        expect(box.attributes('aria-invalid')).toBeUndefined()
        expect(box.attributes('aria-describedby')).toBeUndefined()
      }
    } finally {
      other.destroy()
    }
  })
})

it('accepts a whole autofill value even when replacing the same first digit', async () => {
  await boxes[0].setValue('0')
  await boxes[0].setValue('012345')
  expect(boxes.map(box => box.element.value)).toEqual(['0', '1', '2', '3', '4', '5'])
  expect(wrapper.emitted('complete')).toEqual([['012345']])
})
