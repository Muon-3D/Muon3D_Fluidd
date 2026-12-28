import Vue from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SocketActions } from '@/api/socketActions'
import store from '@/store'

const preview = store.state.gcodePreview
const file = { path: '', filename: 'part.gcode' }
const identity = (id: string) => ({ endpoint_id: id }) as never
const settle = async () => { await new Promise(resolve => setTimeout(resolve, 0)) }
const blocked = () => store.getters['gcodePreview/getWriteBlock']
const connect = () => {
  store.commit('socket/setSocketOpen', true)
  // Even if the printer reuses its numeric connection id.
  store.commit('socket/setConnectionId', '1')
}
const drop = async () => {
  store.commit('socket/setReset')
  await store.dispatch('reset', ['server', 'charts', 'wait', 'gcodePreview'])
}

beforeEach(async () => {
  Object.assign(Vue, { $colorset: { forceResetAll: vi.fn() } })
  vi.spyOn(SocketActions, 'serverMuonIdentity').mockResolvedValue(identity('first'))
  connect()
  store.commit('gcodePreview/setFile', file)
  store.commit('gcodePreview/setMoves', [{ x: 2, filePosition: 0 }])
  store.commit('gcodePreview/setLayers', [{ z: 0.2, move: 0, filePosition: 0 }])
  store.commit('gcodePreview/setViewerState', { showMoves: false })
  await settle()
})
afterEach(async () => {
  await store.dispatch('gcodePreview/reset')
  store.commit('socket/setReset')
  vi.restoreAllMocks()
})

it('retains the completed preview and viewer settings until the original printer answers', async () => {
  const { layers, moves } = preview
  await drop()
  expect(preview.file).toBe(file)
  expect(preview.layers).toBe(layers)
  expect(preview.moves).toBe(moves)
  expect(preview.viewer.showMoves).toBe(false)
  expect(blocked()).toMatch(/offline/i)
  vi.mocked(SocketActions.serverMuonIdentity).mockResolvedValue(identity('FIRST'))
  connect()
  expect(blocked()).toMatch(/confirm/i)
  await settle()
  expect(blocked()).toBe('')
  expect(preview.file).toBe(file)
  await store.dispatch('gcodePreview/reset')
  expect(preview.file).toBeUndefined()
  expect(preview.moves).toHaveLength(0)
})

it('keeps an unconfirmed printer read-only even after the socket opens', async () => {
  await drop()
  vi.mocked(SocketActions.serverMuonIdentity).mockRejectedValue(new Error())
  connect()
  await settle()
  expect(blocked()).toMatch(/confirm/i)
  expect(preview.file).toBe(file)
})

it('forgets the old file if someone else answers at the very same address', async () => {
  await drop()
  vi.mocked(SocketActions.serverMuonIdentity).mockResolvedValue(identity('second'))
  connect()
  await settle()
  expect(SocketActions.serverMuonIdentity).toHaveBeenCalledTimes(2)
  expect(preview.file).toBeUndefined()
  expect(preview.moves).toHaveLength(0)
})

it('ignores an identity reply from a previous socket', async () => {
  let answer!: (value: never) => void
  await drop()
  vi.mocked(SocketActions.serverMuonIdentity).mockReturnValueOnce(new Promise(resolve => { answer = resolve }))
  connect()
  await settle()
  await drop()
  vi.mocked(SocketActions.serverMuonIdentity).mockResolvedValue(identity(''))
  connect()
  answer(identity('first'))
  await settle()
  expect(preview.file).toBe(file)
  expect(blocked()).toMatch(/confirm/i)
})

it('locks while stalled and invalidates an outstanding spool choice on disconnect', async () => {
  store.commit('socket/setSocketStalled', true)
  expect(blocked()).toMatch(/offline/i)
  store.commit('socket/setSocketStalled', false)
  expect(blocked()).toBe('')
  store.commit('spoolman/setDialogState', { show: true, filename: file.filename, preview: preview.source })
  await drop()
  expect(store.state.spoolman.dialog.show).toBe(false)
  expect(store.state.spoolman.dialog.filename).toBeUndefined()
})

it('terminates an unfinished parse on connection reset', async () => {
  const terminate = vi.fn()
  store.commit('gcodePreview/setParserWorker', { terminate })
  await drop()
  expect(terminate).toHaveBeenCalledOnce()
  expect(preview.file).toBeUndefined()
  expect(preview.parserWorker).toBeNull()
})

it('never treats a new answer as proof of who supplied an anonymous file', async () => {
  vi.mocked(SocketActions.serverMuonIdentity).mockResolvedValueOnce(identity(''))
  store.commit('gcodePreview/setFile', { ...file })
  await settle()
  await drop()
  connect()
  await settle()
  expect(blocked()).toMatch(/confirm/i)
})

it('clears the file when a different printer is selected', async () => {
  const { noteOpenStarted } = await import('@/services/printer-pages/generation')
  noteOpenStarted()
  await drop()
  expect(preview.file).toBeUndefined()
})

it('discards a picker response from an earlier connection even if the address was reused', async () => {
  const { default: FilesMixin } = await import('@/mixins/files')
  const { noteOpenStarted } = await import('@/services/printer-pages/generation')
  const methods = (FilesMixin as any).options.methods
  const vm = { $store: store, getFile: vi.fn(async () => ({ data: 'G1 X1' })) }
  const response = methods.getGcode.call(vm, { ...file, size: 10 })
  noteOpenStarted()
  expect(await response).toBeUndefined()
})

it('drops the preview when the account changes', async () => {
  const { cloudState } = await import('@/services/muon-cloud/state')
  const previous = cloudState.account
  try {
    cloudState.account = { id: 'changed' } as never
    expect(blocked()).toBeTruthy()
    await Vue.nextTick()
    expect(preview.file).toBeUndefined()
  } finally {
    cloudState.account = previous
  }
})
