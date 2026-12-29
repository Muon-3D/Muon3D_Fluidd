import { expect, it, vi } from 'vitest'
import { isEqual, mapKeys, takeRightWhile } from 'lodash-es'
import { CameraComponents, I18nLocales, MonacoLanguageImports } from '@/dynamicImports'
import { SocketActions } from '@/api/socketActions'
import { actions as charts } from '../charts/actions'
import { actions as consoleActions } from '../console/actions'

vi.mock('@/api/socketActions', () => ({ SocketActions: { serverWrite: vi.fn() } }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: {} }))
vi.mock('lodash-es', async importOriginal => {
  const helpers = await importOriginal<typeof import('lodash-es')>()
  const tracked = { ...helpers }
  vi.spyOn(tracked, 'isEqual')
  vi.spyOn(tracked, 'mapKeys')
  vi.spyOn(tracked, 'takeRightWhile')
  return tracked
})

it('keys lazy imports by the filename before its first dot without the general mapping helper', () => {
  expect(CameraComponents.DeviceCamera).toBeTypeOf('function')
  expect(I18nLocales.pt_BR).toBeTypeOf('function')
  expect(MonacoLanguageImports['klipper-config']).toBeTypeOf('function')
  expect(mapKeys).not.toHaveBeenCalled()
})

it('compares flat legend switches by key, irrespective of order, and only writes changes', () => {
  const commit = vi.fn()
  const run = charts.saveSelectedLegends as (ctx: unknown, payload: unknown) => void
  const state = { selectedLegends: { bed: false, extruder: true } }
  run({ state, commit }, { extruder: true, bed: false })
  expect(SocketActions.serverWrite).not.toHaveBeenCalled()
  for (const next of [{ bed: true, extruder: true }, { bed: false }, { other: false, extruder: true }]) {
    run({ state, commit }, next)
    expect(commit).toHaveBeenLastCalledWith('setSelectedLegends', next)
    expect(SocketActions.serverWrite).toHaveBeenLastCalledWith('charts.selectedLegends', next)
  }
  expect(SocketActions.serverWrite).toHaveBeenCalledTimes(3)
  expect(isEqual).not.toHaveBeenCalled()
})

it.each([
  [[], []],
  [['text first', 'end'], []],
  [['text first', 'begin', 'text second', 'show'], ['text second', 'show']],
  [['begin title', 'text one', 'end', 'begin next', 'show'], ['begin next', 'show']],
  [['end', 'text one', 'begin', 'show', 'end', 'text two'], ['text two']]
])('replays only the pending prompt lines from %j in order', async (messages, expected) => {
  const run = consoleActions.onGcodeStore as (ctx: unknown, payload: unknown) => Promise<void>
  const dispatch = vi.fn()
  const prefix = '// action:prompt_'
  const lines = messages.map(message => ({ message: prefix + message, type: 'response' }))
  await run({ commit: vi.fn(), dispatch, rootState: {} }, {
    gcode_store: [...lines, { message: prefix + 'end', type: 'command' }, { message: 'ok', type: 'response' }]
  })
  expect(dispatch.mock.calls.map(([action, row]) => [action, row.message]))
    .toEqual(expected.map(line => ['onUpdatePromptDialog', prefix + line]))
  expect(takeRightWhile).not.toHaveBeenCalled()
})
