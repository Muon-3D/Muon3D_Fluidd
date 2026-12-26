import { describe, expect, it, vi } from 'vitest'
import { activePrintTile, mountPrintingNow } from '@/__tests__/printers-authority-fixture'
import { nothingAnswers } from '../../../tests/unit/nothing-answers'

// Nothing on a network answers here unless a test says so (KAN-13965).
nothingAnswers()

describe('Printing now card controls', () => {
  for (const mobile of [false, true]) {
    describe(mobile ? 'compact card' : 'wide card', () => {
      for (const [state, label] of [['printing', 'Pause'], ['paused', 'Resume']] as const) {
        it.each([
          ['viewer', false], [undefined, false], ['unknown', false],
          ['operator', true], ['owner', true], ['LAN-only', true]
        ] as const)(`renders the ${state} controls for %s according to role`, async (role, allowed) => {
          const tile = activePrintTile(state, role, role !== 'LAN-only')
          const wrapper = await mountPrintingNow(tile, mobile)
          try {
            const card = wrapper.findComponent({ name: 'PrintingNowCard' })
            expect(card.classes()).toContain(mobile ? 'now--card' : 'now--wide')
            expect(card.find('[data-tid="printing-now-open"]').exists()).toBe(true)
            expect(card.find(`button[aria-label="${label}"]`).exists()).toBe(allowed)
            expect(card.find('button[aria-label="Stop print"]').exists()).toBe(allowed)
          } finally {
            wrapper.destroy()
          }
        })
      }

      it.each([
        ['pause', 'printing', 'pausePrint'], ['resume', 'paused', 'resumePrint'], ['stop', 'printing', 'cancelPrint']
      ] as const)('ignores an emitted %s from a viewer card', async (action, state, method) => {
        const wrapper = await mountPrintingNow(activePrintTile(state, 'viewer'), mobile)
        try {
          const command = vi.spyOn(wrapper.vm, method).mockImplementation(async () => {})
          wrapper.findComponent({ name: 'PrintingNowCard' }).vm.$emit(action)
          expect(command).not.toHaveBeenCalled()
        } finally {
          wrapper.destroy()
        }
      })
    })
  }
})
