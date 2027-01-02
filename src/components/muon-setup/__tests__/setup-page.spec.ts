import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { setupPage } from '../setup-page'

it('keeps one tint until the last open setup closes, including across a theme change', async () => {
  const tint = document.createElement('meta')
  tint.name = 'theme-color'
  tint.content = '#f2f2f7'
  document.head.append(tint)
  const off = vi.fn()
  let change!: () => void
  const subscribe = vi.fn((receive: () => void) => {
    change = receive
    return off
  })
  vi.stubGlobal('muonTheme', { tint, subscribe })
  const shell = () => mount({
    directives: { setupPage },
    data: () => ({ open: true }),
    template: '<div v-setup-page="open" />'
  })
  const page = shell()
  const dialog = shell()
  try {
    expect(tint.content).toBe('#07090a')
    expect(document.documentElement.classList.contains('setup-open')).toBe(true)
    expect(subscribe).toHaveBeenCalledOnce()
    tint.content = '#141414'
    change()
    page.destroy()
    expect(tint.content).toBe('#07090a')
    await dialog.setData({ open: false })
    expect(tint.content).toBe('#141414')
    expect(document.documentElement.classList.contains('setup-open')).toBe(false)
    expect(off).toHaveBeenCalledOnce()
  } finally {
    page.destroy()
    dialog.destroy()
    tint.remove()
    vi.unstubAllGlobals()
  }
})
