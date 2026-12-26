import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Component, Vue } from 'vue-property-decorator'
import { Debounce } from '../debounce-decorator'

const ran = vi.fn()

@Component({ render: h => h('div') })
class Field extends Vue {
  name = 'field'

  @Debounce(750)
  change (value: string) {
    ran(this.name, value)
  }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  vi.useRealTimers()
  ran.mockClear()
})

it('runs once, after the last call, with its arguments and the component as `this`', () => {
  const field = new Field()
  field.change('a')
  vi.advanceTimersByTime(700)
  field.change('ab')
  vi.advanceTimersByTime(749)
  expect(ran).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(ran.mock.calls).toEqual([['field', 'ab']])
  field.change('abc')
  vi.advanceTimersByTime(750)
  expect(ran).toHaveBeenCalledTimes(2)
})
