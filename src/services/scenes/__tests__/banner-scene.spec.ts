import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyBannerTraces, bannerStillUrl, mountBannerScene, registerScenesOnce } from '../banner-scene'

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('bannerStillUrl', () => {
  it('is the hanging-contours still for the theme', () => {
    expect(bannerStillUrl(true)).toBe('/vendor/muon3d-scenes/stills/contours/banner-show-dark.webp')
    expect(bannerStillUrl(false)).toBe('/vendor/muon3d-scenes/stills/contours/banner-show-light.webp')
  })
})

describe('mountBannerScene', () => {
  function host (): HTMLElement {
    const el = document.createElement('div')
    document.body.appendChild(el)
    return el
  }

  it('mounts the one hanging-contours banner scene (family, pinned scene, step, crop)', () => {
    const el = host()
    mountBannerScene(el, 'control-banner__live')
    const scene = el.querySelector('muon-scene')
    expect(scene).not.toBeNull()
    expect(scene!.getAttribute('family')).toBe('banner')
    expect(scene!.getAttribute('scene')).toBe('contours')
    expect(scene!.getAttribute('step')).toBe('show')
    expect(scene!.getAttribute('crop')).toBe('viewport')
    expect(scene!.getAttribute('aria-hidden')).toBe('true')
    expect(scene!.getAttribute('role')).toBe('presentation')
    expect(scene!.className).toBe('control-banner__live')
  })

  it('mounts only once into a host, and tolerates a missing host', () => {
    const el = host()
    mountBannerScene(el, 'control-banner__live')
    mountBannerScene(el, 'control-banner__live')
    expect(el.querySelectorAll('muon-scene')).toHaveLength(1)
    expect(() => mountBannerScene(undefined, 'control-banner__live')).not.toThrow()
  })
})

describe('registerScenesOnce', () => {
  it('does nothing when muon-scene is already registered', async () => {
    vi.stubGlobal('customElements', { get: () => class {} })
    await expect(registerScenesOnce()).resolves.toBeUndefined()
  })
})

describe('applyBannerTraces', () => {
  it('leaves the banner as it was when the contours module is missing or unusable', () => {
    expect(() => applyBannerTraces(null)).not.toThrow()
    expect(() => applyBannerTraces({} as never)).not.toThrow()
  })
})
