import { describe, expect, it } from 'vitest'
import { isOffline, offlineSet } from '../../../vite.config.startup'

// KAN-5101: what the service worker precaches so a visited Control works with no internet.
describe('the offline set', () => {
  it.each([
    'index.html',
    'assets/Overview-abc123.js',
    'assets/SetupStage-abc123.js',
    'assets/Setup-abc123.js',
    'assets/Setup-abc123.css',
    'assets/Overview-abc123.css',
    'assets/m1-look-B76ahlzV.bin',
    'assets/m1-stage-dark-xyz.webp',
    'assets/muon_link_web_bg-Df2oRmfL.wasm',
    'assets/look-viewer-DwiF8nj5.js',
    'assets/look.worker-DwiF8nj5.js',
    'fonts/krona-one-latin-400-normal.woff2',
    'img/icons/android-chrome-192x192.png',
    'logo_voron.svg',
    'favicon.ico'
  ])('keeps %s', url => {
    expect(isOffline(url)).toBe(true)
  })

  it.each([
    'config.json',
    'release_info.json',
    'build-info.json',
    'sw.js',
    'licenses/muon-link-web/2c5e3b1/LICENSE',
    'monacoeditorwork/json.worker.bundle.js',
    'assets/setupMonaco-DC9Tm_Th.js',
    'assets/onigasm-kQxuTr47.wasm',
    'assets/codicon-DCmgc-ay.ttf',
    'assets/index-abc.js.map'
  ])('leaves out %s', url => {
    expect(isOffline(url)).toBe(false)
  })

  it('is the manifest transform', () => {
    const { manifest, warnings } = offlineSet()([{ url: 'index.html' }, { url: 'config.json' }, { url: 'assets/a.glb' }])
    expect(manifest.map(e => e.url)).toEqual(['index.html', 'assets/a.glb'])
    expect(warnings).toEqual([])
  })
})
