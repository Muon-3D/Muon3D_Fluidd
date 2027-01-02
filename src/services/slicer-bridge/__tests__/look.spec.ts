import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readLook } from '../look'

describe('readLook', () => {
  let root: HTMLDivElement

  beforeEach(() => {
    root = document.createElement('div')
    document.body.append(root)
  })

  afterEach(() => {
    root.remove()
  })

  it('returns the theme and no tokens when the root sets no --m3d-* properties', () => {
    expect(readLook(root, 'light')).toEqual({ theme: 'light', tokens: {} })
    expect(readLook(root, 'dark')).toEqual({ theme: 'dark', tokens: {} })
  })

  it('resolves a colour token through the probe', () => {
    root.style.setProperty('--m3d-bg', 'rgb(10, 20, 30)')

    expect(readLook(root, 'dark')).toEqual({ theme: 'dark', tokens: { bg: 'rgb(10, 20, 30)' } })
  })

  it('resolves a hex colour to the rgb() the probe computes', () => {
    root.style.setProperty('--m3d-accent', '#ff0000')

    expect(readLook(root, 'light').tokens).toEqual({ accent: 'rgb(255, 0, 0)' })
  })

  it('omits a colour token the probe cannot make sense of', () => {
    root.style.setProperty('--m3d-bg', 'not-a-colour')
    root.style.setProperty('--m3d-text', 'var(--undefined-token)')

    expect(readLook(root, 'light').tokens).toEqual({})
  })

  it('passes lengths, shadows and font stacks through as written', () => {
    root.style.setProperty('--m3d-radius-sm', '6px')
    root.style.setProperty('--m3d-shadow-float', '0 4px 16px rgb(0 0 0 / 0.2)')
    root.style.setProperty('--m3d-font-sans', 'Inter, sans-serif')

    expect(readLook(root, 'light').tokens).toEqual({
      'radius-sm': '6px',
      'shadow-float': '0 4px 16px rgb(0 0 0 / 0.2)',
      'font-sans': 'Inter, sans-serif'
    })
  })

  it('reads several tokens at once, colours resolved and the rest as written', () => {
    root.style.setProperty('--m3d-surface', 'rgb(1, 2, 3)')
    root.style.setProperty('--m3d-radius-md', '12px')
    root.style.setProperty('--m3d-border', 'rgb(4, 5, 6)')

    expect(readLook(root, 'dark')).toEqual({
      theme: 'dark',
      tokens: { surface: 'rgb(1, 2, 3)', 'radius-md': '12px', border: 'rgb(4, 5, 6)' }
    })
  })

  it('trims whitespace around a token value', () => {
    root.style.setProperty('--m3d-radius-sm', '  8px  ')

    expect(readLook(root, 'light').tokens).toEqual({ 'radius-sm': '8px' })
  })

  it('leaves no probe behind, keeping whatever the root already held', () => {
    const child = document.createElement('p')
    root.append(child)

    root.style.setProperty('--m3d-bg', 'rgb(10, 20, 30)')
    readLook(root, 'light')

    expect(root.children).toHaveLength(1)
    expect(root.contains(child)).toBe(true)
    expect(root.querySelector('span')).toBeNull()
  })

  it('only reads properties under its own --m3d- prefix', () => {
    root.style.setProperty('--bg', 'rgb(10, 20, 30)')
    root.style.setProperty('--m3d', 'rgb(10, 20, 30)')

    expect(readLook(root, 'light').tokens).toEqual({})
  })
})
