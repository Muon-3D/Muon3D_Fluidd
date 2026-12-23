import { describe, expect, it } from 'vitest'
import Printers from '../Printers.vue'

// KAN-12952: the reason is said at the card, or at the foot where no card shows it, as cards come and go.
describe('where the reason a printer did not open is said', () => {
  const { placeProblem } = (Printers as any).options.methods

  it('follows the card', () => {
    const $el = document.createElement('div')
    const vm = { $el, problemAtCard: false }
    placeProblem.call(vm)
    expect(vm.problemAtCard).toBe(false)
    $el.innerHTML = '<div class="hcard"><p data-tid="route-problem"></p></div>'
    placeProblem.call(vm)
    expect(vm.problemAtCard).toBe(true)
    $el.innerHTML = ''
    placeProblem.call(vm)
    expect(vm.problemAtCard).toBe(false)
  })
})
