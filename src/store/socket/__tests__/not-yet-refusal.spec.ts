import { describe, expect, it, vi } from 'vitest'
import { actions } from '../actions'
import { EventBus } from '@/eventBus'

/** A printer that is not set up refuses a press: the press says why. Only reads Control makes itself are silent. */
const refuse = async (method: string) => {
  const said = vi.spyOn(EventBus, '$emit').mockImplementation(() => EventBus as never)
  await (actions.onSocketError as (c: object, p: object) => Promise<void>)(
    { commit: vi.fn(), dispatch: vi.fn(), rootState: { config: { apiUrl: 'http://192.168.1.20' } }, rootGetters: {} },
    { code: 403, message: 'no', data: { reason: 'setup_not_finished' }, __request__: { method } })
  const times = said.mock.calls.length
  said.mockRestore()
  return times
}

describe('a refusal of a printer that is not set up', () => {
  it.each(['printer.print.pause', 'printer.print.cancel', 'printer.gcode.script', 'machine.reboot'])('is said for %s', async method => {
    expect(await refuse(method)).toBe(1)
  })

  it.each(['server.info', 'server.files.list', 'printer.objects.subscribe'])('is silent for %s', async method => {
    expect(await refuse(method)).toBe(0)
  })
})

it('explains a set-up host refusal over the socket', async () => {
  const said = vi.spyOn(EventBus, '$emit')
  await (actions.onSocketError as (c: object, p: object) => Promise<void>)(
    { commit: vi.fn(), dispatch: vi.fn(), rootState: {}, rootGetters: {} },
    { code: 403, message: 'muon_setup: Host is not this printer', __request__: { method: 'server.muon.setup.driver' } })
  expect(said).toHaveBeenCalledWith(expect.stringContaining('Wi-Fi'), { type: 'error' })
  said.mockRestore()
})
