import { expect, it, vi } from 'vitest'
import Vue from 'vue'
import store from '@/store'

const publish = (key: string, payload: unknown) => store.commit('printer/setSocketNotify', { key, payload })

it.each([
  ['configfile', 'settings', 'getPrinterSettings'],
  ['configfile', 'config', 'getPrinterConfig'],
  ['gcode', 'commands', 'getAvailableCommands']
])('observes replacement of %s.%s without walking every section', async (key, field, getter) => {
  const read = (name: string) => field === 'commands'
    ? store.getters['printer/' + getter][name]
    : store.getters['printer/' + getter](name)
  const changed = vi.fn()
  const stop = store.watch(() => read('item0')?.value, changed)
  const sections = Object.fromEntries(Array.from({ length: 512 }, (_, i) => ['item' + i, { value: i }]))
  try {
    publish(key, { [field]: sections })
    await Vue.nextTick()
    expect(read('item0').value).toBe(0)
    expect(read('item511').value).toBe(511)
    expect(changed).toHaveBeenCalledOnce()
    expect(Object.isFrozen(sections)).toBe(false)
    const table = store.state.printer.printer[key][field]
    expect(Object.keys(table).filter(name => '__ob__' in table[name])).toHaveLength(0)
    publish(key, { [field]: { item0: { value: 123 } } })
    await Vue.nextTick()
    expect(read('item0').value).toBe(123)
    expect(read('item511')).toBeUndefined()
    expect(changed).toHaveBeenCalledTimes(2)
  } finally {
    stop()
    store.commit('printer/setReset')
  }
})

it('preserves pending changes, live warnings and later settings updates', async () => {
  const current = () => store.state.printer.printer.configfile
  const changes = vi.fn()
  const stop = store.watch(() => current().warnings.length, changes)
  try {
    publish('configfile', { settings: { extruder: { max_temp: 220 } }, save_config_pending: true, warnings: [] })
    publish('configfile', { warnings: ['warning'] })
    await Vue.nextTick()
    expect(changes).toHaveBeenCalledOnce()
    expect(Object.isFrozen(current().warnings)).toBe(false)
    publish('configfile', { settings: { extruder: { max_temp: 205 } } })
    expect(store.getters['printer/getPrinterSettings']('extruder.max_temp')).toBe(205)
    expect(current().save_config_pending).toBe(true)
    expect(current().warnings).toEqual(['warning'])
    publish('configfile', { save_config_pending: false })
    expect(current().settings.extruder.max_temp).toBe(205)
    expect(current().save_config_pending).toBe(false)
  } finally {
    stop()
    store.commit('printer/setReset')
  }
})
