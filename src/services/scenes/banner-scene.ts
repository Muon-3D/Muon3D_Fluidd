/**
 * The hanging-contours banner scene, loaded at run time from /vendor/muon3d-scenes/ (outside the bundle graph).
 * Shared by the page banner (ControlBanner) and the account menu's header card, so both load, register and
 * mount the one `<muon-scene family="banner" scene="contours">`, with the same still. The scene is pinned
 * (KAN-9889: hanging contours is the default banner): left to the registry default, a future re-pin of the
 * banner family would silently change every page's banner.
 */
import { useBannerTraces, type ContoursModule } from './banner-traces'

export const scenesPath = '/vendor/muon3d-scenes/'

type SceneModule = { defineMuonScene: (options: { base: URL }) => void }

/** The banner's first-paint still for a theme. */
export function bannerStillUrl (dark: boolean): string {
  return `${scenesPath}stills/contours/banner-show-${dark ? 'dark' : 'light'}.webp`
}

export async function registerScenesOnce (): Promise<void> {
  if (customElements.get('muon-scene')) return
  const base = new URL(scenesPath, window.location.origin)
  const entry = new URL('element.js', base).href
  const contours = new URL('scene-contours.js', base).href
  const [{ defineMuonScene }, scene] = await Promise.all([
    import(/* @vite-ignore */ entry) as Promise<SceneModule>,
    // The dots are an extra: a contours module that will not load leaves the banner as it was.
    (import(/* @vite-ignore */ contours) as Promise<ContoursModule>).catch(() => null)
  ])
  if (customElements.get('muon-scene')) return
  applyBannerTraces(scene)
  defineMuonScene({ base })
}

/** Use the banner's own trace dots when the contours module is usable; otherwise change nothing. */
export function applyBannerTraces (scene: ContoursModule | null): void {
  if (!scene) return
  try {
    useBannerTraces(scene)
  } catch { /* an unexpected module shape: keep the scene's own uniforms */ }
}

/** Puts the banner scene into `host` (once) under the given class. */
export function mountBannerScene (host: HTMLElement | undefined, className: string): void {
  if (!host || host.firstChild) return
  const scene = document.createElement('muon-scene')
  scene.setAttribute('family', 'banner')
  scene.setAttribute('scene', 'contours')
  scene.setAttribute('step', 'show')
  scene.setAttribute('crop', 'viewport')
  scene.setAttribute('aria-hidden', 'true')
  scene.setAttribute('role', 'presentation')
  scene.className = className
  host.appendChild(scene)
}
