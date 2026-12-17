import { describe, expect, it, vi } from 'vitest'
import { activePrintTile, mountPrintingNow } from '@/__tests__/printers-authority-fixture'

describe('Group card controls', () => {
  for (const mobile of [false, true]) {
    describe(mobile ? 'phone' : 'desktop', () => {
      it.each([
        ['pause', 'printing', 'pausePrint'], ['resume', 'paused', 'resumePrint']
      ] as const)('ignores an emitted %s from a viewer card', async (action, state, method) => {
        const wrapper = await mountPrintingNow(activePrintTile(state, 'viewer'), mobile)
        try {
          const command = vi.spyOn(wrapper.vm, method).mockImplementation(async () => {})
          wrapper.findComponent({ name: 'PrinterTileGrid' }).vm.$emit('quick-action', activePrintTile(state, 'viewer'), action)
          expect(command).not.toHaveBeenCalled()
        } finally {
          wrapper.destroy()
        }
      })
    })
  }
})
