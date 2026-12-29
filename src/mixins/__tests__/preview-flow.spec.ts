import { expect, it } from 'vitest'
import ControlMixin from '../control'
import { fastPercent, speedChoices } from '@/services/control/speed'

it('uses the precomputed flow for this print without reading its moves again', () => {
  const moves = new Proxy([], { get: () => { throw new Error('unexpected scan') } })
  const state = {
    gcodePreview: { peakFlow: 10, maxFlow: 14 },
    printer: { printer: {} }
  }
  const choices = (ControlMixin as any).options.computed.speedChoices.get
  expect(choices.call({ $store: { state }, printMoves: moves })).toEqual(speedChoices(fastPercent(10, 14), true))
  expect(choices.call({ $store: { state }, printMoves: null })).toEqual(speedChoices(fastPercent(null, 14), false))
})
