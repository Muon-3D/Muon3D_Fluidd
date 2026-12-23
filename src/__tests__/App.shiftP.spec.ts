import { describe, expect, it } from 'vitest'
import { activePrintTile, pressShiftP } from './printers-authority-fixture'

describe('Shift+P printer shortcuts', () => {
  for (const [state, action] of [['printing', 'pause'], ['paused', 'resume']] as const) {
    it.each(['viewer', undefined])(`ignores Shift+P for a %s cloud role when ${state}`, async role => {
      const result = await pressShiftP(activePrintTile(state, role))
      expect(result.pause).not.toHaveBeenCalled()
      expect(result.resume).not.toHaveBeenCalled()
      expect(result.handled).toBe(false)
    })

    it(`ignores Shift+P on a page that is not the connected printer's when ${state}`, async () => {
      const result = await pressShiftP(activePrintTile(state, 'owner'), false)
      expect(result.pause).not.toHaveBeenCalled()
      expect(result.resume).not.toHaveBeenCalled()
      expect(result.handled).toBe(false)
    })

    it.each(['operator', 'owner', 'LAN-only'])(`runs Shift+P for %s when ${state}`, async role => {
      const result = await pressShiftP(activePrintTile(state, role, role !== 'LAN-only'))
      expect(result[action]).toHaveBeenCalledOnce()
      expect(result[action === 'pause' ? 'resume' : 'pause']).not.toHaveBeenCalled()
      expect(result.handled).toBe(true)
    })
  }
})
