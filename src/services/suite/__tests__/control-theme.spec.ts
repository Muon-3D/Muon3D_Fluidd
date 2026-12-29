import { afterEach, expect, it, vi } from 'vitest'
import { controlDark } from '../control-dark'
import { readFileSync } from 'node:fs'
import { accountAppearance } from '@/services/settings/account-appearance'
import { actions } from '@/store/config/actions'

afterEach(() => {
  vi.restoreAllMocks()
  delete window.muonTheme
  localStorage.clear()
})

it('uses the first paint choice through a late account read and preserves automatic mode', () => {
  const set = vi.fn()
  window.muonTheme = { mode: 'auto', resolved: 'dark', chosen: true, set, subscribe: vi.fn() }
  localStorage.setItem('muon3d.theme', 'light')
  expect(controlDark()).toBe(true)
  localStorage.setItem('muon3d.theme', 'auto')
  expect(controlDark()).toBe(true)
  for (const module of ['src/plugins/vuetify.ts', 'src/store/config/state.ts']) {
    expect(readFileSync(module, 'utf8')).toContain('controlDark()')
  }
  expect(localStorage.getItem('muon3d.theme')).toBe('auto')
  vi.spyOn(accountAppearance, 'read').mockReturnValue({ mode: 'light', color: '#7aa7ff' })
  const commit = vi.fn()
  const context = { state: { uiSettings: { theme: { mode: 'light', isDark: false } } }, commit, dispatch: vi.fn() }
  ;(actions.applyAppearance as unknown as (ctx: typeof context) => void)(context)
  expect(commit).toHaveBeenCalledWith('setThemeMode', 'auto')
  expect(commit).toHaveBeenCalledWith('setSaveByPath', { path: 'uiSettings.theme.isDark', value: true })
  expect(commit).toHaveBeenCalledWith('setSaveByPath', { path: 'uiSettings.theme.color', value: '#7aa7ff' })
  expect(set).not.toHaveBeenCalled()
})

it('sends an explicit settings change to both the browser and the existing preference service', () => {
  const set = vi.fn()
  window.muonTheme = { mode: 'dark', resolved: 'dark', chosen: true, set, subscribe: vi.fn() }
  const save = vi.spyOn(accountAppearance, 'save').mockImplementation(() => undefined)
  const dispatch = vi.fn()
  const change = actions.setAppearance as unknown as (ctx: { dispatch: typeof dispatch }, patch: { mode?: string, color?: string }) => void
  change({ dispatch }, { mode: 'auto' })
  expect(set).toHaveBeenCalledWith('auto')
  expect(save).toHaveBeenCalledWith({ mode: 'auto' })
  change({ dispatch }, { color: '#7aa7ff' })
  expect(set).toHaveBeenCalledTimes(1)
})

it('imports an explicit account mode once for a browser with no choice yet', () => {
  const set = vi.fn()
  window.muonTheme = { mode: 'dark', resolved: 'dark', chosen: false, set, subscribe: vi.fn() }
  vi.spyOn(accountAppearance, 'accountMode', 'get').mockReturnValue('light')
  vi.spyOn(accountAppearance, 'read').mockReturnValue({ mode: 'light' })
  const context = { state: { uiSettings: { theme: { isDark: true } } }, commit: vi.fn(), dispatch: vi.fn() }
  const apply = actions.applyAppearance as unknown as (ctx: typeof context) => void
  apply(context)
  expect(set).toHaveBeenCalledWith('light')
  window.muonTheme = { ...window.muonTheme, chosen: true }
  apply(context)
  expect(set).toHaveBeenCalledTimes(1)
})

it('ignores a stale device event when the shared theme already owns the screen', async () => {
  window.muonTheme = { mode: 'auto', resolved: 'dark', chosen: true, set: vi.fn(), subscribe: vi.fn() }
  const context = { state: { uiSettings: { theme: { mode: 'auto', isDark: true } } }, commit: vi.fn(), dispatch: vi.fn() }
  const apply = actions.applySystemDark as unknown as (ctx: typeof context, dark: boolean) => Promise<void>
  await apply(context, false)
  expect(context.commit).not.toHaveBeenCalled()
  expect(context.dispatch).not.toHaveBeenCalled()
})
