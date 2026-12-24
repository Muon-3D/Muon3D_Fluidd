import { afterEach, describe, expect, it } from 'vitest'
import { setPageWaitsSource } from '@/router/printerSlugSource'
import { activePrintTile, pressShiftP } from './printers-authority-fixture'

describe('Shift+P printer shortcuts', () => {
  afterEach(() => { setPageWaitsSource(() => null) })

  it.each(['printing', 'paused'] as const)("does nothing to the open printer (%s) while the page's own is not open yet", async state => {
    setPageWaitsSource(() => 'Oak')
    const result = await pressShiftP(activePrintTile(state, 'owner'))
    expect(result.pause).not.toHaveBeenCalled()
    expect(result.resume).not.toHaveBeenCalled()
  })

  for (const [state, action] of [['printing', 'pause'], ['paused', 'resume']] as const) {
    it.each(['viewer', undefined])(`ignores Shift+P for a %s cloud role when ${state}`, async role => {
      const result = await pressShiftP(activePrintTile(state, role))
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
