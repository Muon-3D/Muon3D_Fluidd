import { afterEach, expect, it, vi } from 'vitest'
import { progressFavicon } from '../progress-favicon'

function tab () {
  const icon = document.createElement('link')
  icon.rel = 'icon'
  icon.type = 'image/svg+xml'
  icon.href = '/img/muon/v1/dark.svg'
  document.head.append(icon)
  // Even a call through the legacy signature must not draw or encode a canvas.
  const context = new Proxy({}, { get: () => () => undefined, set: () => true })
  const toDataURL = vi.fn(() => 'data:image/png;base64,legacy')
  const create = vi.spyOn(document, 'createElement').mockImplementation(() => ({ getContext: () => context, toDataURL }) as unknown as HTMLCanvasElement)
  return { icon, create, toDataURL }
}

afterEach(() => {
  vi.restoreAllMocks()
  document.head.querySelectorAll('link[rel="icon"]').forEach(node => node.remove())
})

it('reuses the shared icon without drawing once, however often progress is read', () => {
  const { icon, create, toDataURL } = tab()
  for (let i = 0; i < 50; i++) expect(progressFavicon(42, '#abcdef')).toBe(icon.href)
  expect(toDataURL).not.toHaveBeenCalled()
  expect(create).not.toHaveBeenCalled()
  expect(document.head.querySelectorAll('link[rel="icon"]')).toHaveLength(1)
})

it('follows a theme change, independently of the percentage and printer accent', () => {
  const { icon, create, toDataURL } = tab()
  expect(progressFavicon(10, '#111111')).toBe(icon.href)
  expect(progressFavicon(11, '#111111')).toBe(icon.href)
  expect(progressFavicon(11, '#222222')).toBe(icon.href)
  icon.href = '/img/muon/v1/light.svg'
  expect(progressFavicon(11, '#222222')).toBe(icon.href)
  expect(toDataURL).not.toHaveBeenCalled()
  expect(create).not.toHaveBeenCalled()
})

it('never creates a fallback or keeps the last printer image after the tab icon is removed', () => {
  const { icon, create } = tab()
  expect(progressFavicon(100, '#ff0000')).toBe(icon.href)
  icon.remove()
  expect(progressFavicon(100, '#ff0000')).toBe('')
  expect(create).not.toHaveBeenCalled()
})
