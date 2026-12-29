import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { EventBus } from '@/eventBus'
import SetupPartsDialog from '../SetupPartsDialog.vue'
import { panelStore } from '@/components/control/__tests__/panel-fixture'
import { clearPending, needParts, partsGate } from '@/services/setup-anim/gate'
import { guardedStart } from '@/services/print-start/guard'
import { httpClientActions } from '@/api/httpClientActions'
import { fresh } from '@/services/print-start/__tests__/fresh'
import { notePrintInterrupted } from '@/services/print-start/interrupt'

let destroy: () => void
afterEach(() => {
  destroy?.()
  clearPending()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const click = (button: { element: Element }) => {
  button.element.dispatchEvent(new MouseEvent('click', { detail: 1 }))
  return Vue.nextTick()
}

function show (print = false) {
  vi.useFakeTimers()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const store = panelStore()
  const route = Vue.observable({ fullPath: '/control', params: {} })
  const status = store.state.printer.printer
  Vue.set(store.state, 'socket', { open: true, connectionId: 'first' })
  const missing = Vue.observable({ home_z: ['plate_absent'], home_xy: [], print: ['plate_absent'] })
  Vue.set(status, 'm1_machine', { missing })
  const w = mount(SetupPartsDialog, {
    stubs: { 'v-dialog': { props: ['value'], template: '<div v-if="value"><slot /></div>' } },
    mocks: { $store: store, $route: route, $t: (key: string) => key }
  })
  destroy = () => w.destroy()
  const start = vi.fn()
  if (!print) needParts(status, 'home', start)
  const fit = async () => { missing.home_z = []; missing.print = []; await Vue.nextTick() }
  const button = () => w.find('[data-tid="parts-go"]')
  const press = async () => {
    const b = button()
    await b.trigger('pointerdown')
    await click(b)
  }
  return { w, fit, start, route, store, status, missing, button, press }
}

it('fitting alone never sends, even after the ten minute expiry', async () => {
  const s = show()
  await Vue.nextTick()
  await s.fit()
  expect(s.start).not.toHaveBeenCalled()
  expect(s.button().exists()).toBe(true)
  vi.advanceTimersByTime(600000)
  expect(partsGate.pending).toBeNull()
  expect(s.start).not.toHaveBeenCalled()
})

it('a fresh press sends exactly once, including a second click in the same tick', async () => {
  const s = show()
  await s.fit()
  const b = s.button()
  await b.trigger('pointerdown')
  await Promise.all([click(b), click(b)])
  expect(s.start).toHaveBeenCalledTimes(1)
  expect(partsGate.pending).toBeNull()
})

it('removing and refitting the plate discards a press that began earlier', async () => {
  const s = show()
  await s.fit()
  await s.button().trigger('pointerdown')
  s.missing.home_z = ['plate_absent']
  await Vue.nextTick()
  expect(s.button().exists()).toBe(false)
  await s.fit()
  await click(s.button())
  expect(s.start).not.toHaveBeenCalled()
  await s.press()
  expect(s.start).toHaveBeenCalledOnce()
})

it.each(['role', 'busy', 'offline', 'reconnect', 'switch', 'route', 'pagehide', 'other tab', 'interrupt', 'expired', 'part', 'unknown'])('rechecks %s even before the next render', async reason => {
  const s = show()
  await s.fit()
  const b = s.button()
  await b.trigger('pointerdown')
  const { state, getters } = s.store
  switch (reason) {
    case 'role': getters['auth/getAuthenticated'] = false; break
    case 'busy': getters['printer/getPrinterState'] = 'busy'; break
    case 'offline': getters['socket/getConnectionState'] = false; getters['socket/getConnectionState'] = true; break
    case 'reconnect': state.socket.connectionId = 'second'; break
    case 'switch': state.config.apiUrl = 'another'; break
    case 'route': s.route.fullPath = '/jobs'; break
    case 'pagehide': window.dispatchEvent(new Event('pagehide')); break
    case 'other tab': window.dispatchEvent(new StorageEvent('storage', { key: 'parts-press' })); break
    case 'interrupt': notePrintInterrupted(); break
    case 'expired': vi.setSystemTime(Date.now() + 600001); break
    case 'part': s.missing.home_z = ['plate_absent']; break
    case 'unknown': s.status.m1_machine = null; break
  }
  await click(b)
  expect(s.start).not.toHaveBeenCalled()
  if (!['part', 'unknown'].includes(reason)) expect(partsGate.pending).toBeNull()
})

it.each(['parts-later', 'm3-dlg-close'])('drops the action on %s', async tid => {
  const s = show()
  await s.fit()
  await s.w.find(`[data-tid="${tid}"]`).trigger('click')
  expect(partsGate.pending).toBeNull()
  expect(s.start).not.toHaveBeenCalled()
})

it.each([true, false])('starts only after the press and fresh checks (same connection %s)', async same => {
  const s = show(true)
  const answer = fresh()
  Object.assign(answer.data.result.status, { m1_machine: { missing: { print: [] } } })
  const read = vi.spyOn(httpClientActions, 'get').mockResolvedValue(answer as never)
  const result = guardedStart({ key: s.store.state.config.apiUrl, start: s.start })
  await Vue.nextTick()
  expect(read).not.toHaveBeenCalled()
  await s.fit()
  await s.press()
  if (!same) s.store.state.socket.connectionId = 'another'
  await result
  expect(s.start).toHaveBeenCalledTimes(same ? 1 : 0)
  if (same) expect(read).toHaveBeenCalledTimes(2)
})

it('does not accept an old key or click on a replacement question', async () => {
  const s = show()
  await s.fit()
  const old = s.button()
  await old.trigger('keydown.enter')
  s.missing.home_z = ['plate_absent']
  const next = vi.fn()
  needParts(s.status, 'home', next)
  await s.fit()
  await old.trigger('click')
  expect(next).not.toHaveBeenCalled()
  expect(s.start).not.toHaveBeenCalled()
  await s.button().trigger('keydown.enter')
  await s.button().trigger('click')
  expect(next).toHaveBeenCalledOnce()
})

it('an incomplete answer after a print wait cannot start the file', async () => {
  const s = show(true)
  vi.spyOn(httpClientActions, 'get').mockResolvedValue(fresh() as never)
  const result = guardedStart({ key: 'test', start: s.start })
  await s.fit()
  await s.press()
  expect((await result).kind).toBe('held')
  expect(s.start).not.toHaveBeenCalled()
})

it('warns before fitting parts for an existing printer-side print, without granting permission', async () => {
  const s = show(true)
  const machine = s.status.m1_machine
  Vue.set(machine, 'gate', { action: 'print', missing: ['plate_absent'], since: 1 })
  await Vue.nextTick()
  expect(s.w.find('[data-tid="parts-held"]').exists()).toBe(true)
  expect(s.button().exists()).toBe(false)
  Vue.set(machine, 'asks_before_start', true)
  await Vue.nextTick()
  expect(s.w.find('[data-tid="parts-held"]').exists()).toBe(false)
  expect(s.start).not.toHaveBeenCalled()
})

it('ignores a stale press when another tab already answered, even before the storage event', async () => {
  const s = show()
  await s.fit()
  localStorage.setItem('parts-press', 'newer')
  await s.press()
  expect(partsGate.pending).toBeNull()
  expect(s.start).not.toHaveBeenCalled()
})

it('does not accept a press held for over three seconds', async () => {
  const s = show()
  await s.fit()
  const say = vi.spyOn(EventBus, '$emit')
  await s.button().trigger('pointerdown')
  vi.advanceTimersByTime(3001)
  await click(s.button())
  expect(s.start).not.toHaveBeenCalled()
  expect(partsGate.pending).toBeNull()
  expect(say).toHaveBeenCalledWith('That press took too long. Press again.', expect.objectContaining({ type: 'warning' }))
})

it.each(['plate', 'age'])('checks %s throughout the read after the new press', async reason => {
  const s = show(true)
  const answer = fresh()
  Object.assign(answer.data.result.status, { m1_machine: { missing: { print: [] } } })
  let finish!: () => void
  const read = new Promise(resolve => { finish = () => resolve(answer) })
  vi.spyOn(httpClientActions, 'get').mockReturnValue(read as never)
  const result = guardedStart({ key: 'test', start: s.start })
  await s.fit()
  await s.button().trigger('pointerdown')
  vi.advanceTimersByTime(2000)
  await click(s.button())
  if (reason === 'plate') {
    s.missing.print = ['plate_absent']
    s.missing.print = []
  } else vi.advanceTimersByTime(1001)
  finish()
  expect((await result).kind).toBe('held')
  expect(s.start).not.toHaveBeenCalled()
})

it.each([{}, { missing: {} }, { missing: { home_xy: [] } }])('M3 accepts an older selected printer with %j', async machine => {
  const s = show(true)
  s.status.m1_machine = machine
  const answer = fresh()
  Object.assign(answer.data.result.status, { m1_machine: machine })
  const read = vi.spyOn(httpClientActions, 'get').mockResolvedValue(answer as never)
  expect((await guardedStart({ key: 'test', start: s.start })).kind).toBe('sent')
  expect(read).toHaveBeenCalledTimes(2)
  expect(s.start).toHaveBeenCalledOnce()
  expect(partsGate.pending).toBeNull()
})

it('M6 allows the new start press when only printer checks remain', async () => {
  const s = show(true)
  const answer = fresh()
  const machine = { missing: { print: ['filament_absent', 'bed_power_starting'] }, ready: { print: false } }
  Object.assign(answer.data.result.status, { m1_machine: machine })
  vi.spyOn(httpClientActions, 'get').mockResolvedValue(answer as never)
  const result = guardedStart({ key: 'test', start: s.start })
  await Vue.nextTick()
  expect(partsGate.pending?.action).toBe('print')
  s.status.m1_machine = machine
  await Vue.nextTick()
  expect(s.button().exists()).toBe(true)
  expect(s.start).not.toHaveBeenCalled()
  await s.press()
  expect((await result).kind).toBe('sent')
  expect(s.start).toHaveBeenCalledOnce()
})

it('has the movement warning in all languages beside the existing actions', () => {
  const locales = import.meta.glob<{ app: { fitted: Record<string, string> } }>('../../../locales/*.yaml', { eager: true, import: 'default' })
  expect(Object.keys(locales)).toHaveLength(21)
  for (const [file, { app }] of Object.entries(locales)) {
    expect(app.fitted.uncertain, file).toMatch(/Control/)
    expect(app.fitted.later, file).toBeTruthy()
    if (file.endsWith('/en.yaml')) expect(app.fitted.uncertain).toBe("Control can't tell whether this moves the printer.")
  }
})

it('answers with just the list this printer supports and passes the original clock', async () => {
  const s = show()
  Vue.delete(s.missing, 'home_xy')
  needParts(s.status, 'home', s.start)
  await s.fit()
  expect(s.button().exists()).toBe(true)
  await s.button().trigger('pointerdown')
  vi.advanceTimersByTime(2000)
  await click(s.button())
  const expired = s.start.mock.calls[0][0]
  expect(expired()).toBe(false)
  vi.advanceTimersByTime(1001)
  expect(expired()).toBe(true)
})

it('shows the fault that still prevents a move after fitting', async () => {
  const s = show()
  s.missing.home_z = ['load_cell_fault']
  await Vue.nextTick()
  expect(s.button().exists()).toBe(false)
  expect(s.w.text()).toMatch(/load cell/i)
})
