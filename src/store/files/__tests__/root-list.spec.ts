import { expect, it, vi } from 'vitest'
import Vue from 'vue'
import store from '@/store'
import type { MoonrakerRootFile } from '../types'

it('publishes the whole config list without observing individual file fields', async () => {
  const read = () => store.getters['files/getRootFiles']('config') as MoonrakerRootFile[] | undefined
  const theme = () => store.getters['config/getCustomThemeFile']('custom', ['.css'])
  const change = vi.fn()
  const stop = store.watch(theme, change)
  const send = (paths: string[]) => {
    const files = paths.map(path => ({ path, modified: 0, size: 0, permissions: 'r' }))
    const payload = Object.assign(files, { __request__: { params: { root: 'config' } } })
    return store.dispatch('files/onServerFilesListRoot', payload)
  }
  try {
    const paths = Array.from({ length: 999 }, (_, i) => i + '.cfg')
    const css = '.fluidd-theme/custom.css'
    await send([...paths, css])
    await Vue.nextTick()
    expect(theme()).toBe(css)
    expect(change).toHaveBeenCalledOnce()
    const files = read()!
    expect(files).toHaveLength(1000)
    expect(files).not.toHaveProperty('__request__')
    expect(files.filter(file => '__ob__' in file)).toHaveLength(0)
    await send([])
    await Vue.nextTick()
    expect(change).toHaveBeenCalledTimes(2)
    expect(read()).toEqual([])
    expect(theme()).toBeUndefined()
    expect(files).toHaveLength(1000)
  } finally {
    stop()
    store.commit('files/setReset')
  }
})
