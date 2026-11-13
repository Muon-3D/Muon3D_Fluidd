import { describe, expect, it, vi } from 'vitest'
import { readability } from '@ctrl/tinycolor'
import { actions } from '../actions'

const theme = vi.hoisted(() => ({
  dark: true,
  currentTheme: {} as Record<string, string>,
  themes: { dark: { logo: '' }, light: { logo: '' } }
}))
vi.mock('@/plugins/vuetify', () => ({ default: { framework: { theme, icons: { values: {} } } } }))
vi.mock('@/api/socketActions', () => ({ SocketActions: { serverWrite: vi.fn() } }))

/** Runs onThemeChange as the store would, and reads back what it set. */
async function change (color: string, isDark: boolean) {
  await (actions as any).onThemeChange({}, { color, isDark, logo: { src: '', dark: '', light: '' }, style: 'glass' })
  return {
    primary: theme.currentTheme.primary,
    onAccent: document.documentElement.style.getPropertyValue('--m3d-on-accent')
  }
}

describe('onThemeChange, the one light accent', () => {
  it('is exactly #1e7f79 in light for the default teal, with white on it, whatever the case', async () => {
    for (const color of ['#80d6d1', '#80D6D1']) {
      const set = await change(color, false)
      expect(set.primary).toBe('#1e7f79')
      expect(set.onAccent).toBe('#ffffff')
    }
  })

  it('holds a pale custom colour to 4.5:1 on white in light', async () => {
    const set = await change('#ffd54f', false)
    expect(set.primary).not.toBe('#ffd54f')
    expect(readability(set.primary, '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })

  it('leaves a custom colour that already reads on white as it was, in light', async () => {
    expect((await change('#1e7f79', false)).primary).toBe('#1e7f79')
    expect((await change('#0b3d91', false)).primary).toBe('#0b3d91')
  })

  it('leaves the colour unchanged in dark, the default teal and a custom one alike', async () => {
    expect((await change('#80d6d1', true)).primary).toBe('#80d6d1')
    expect((await change('#ffd54f', true)).primary).toBe('#ffd54f')
  })
})
