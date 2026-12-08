/**
 * KAN-9149: every package the dev service worker and the worker registration load must be pre-bundled for e2e.
 * A package Vite only meets at runtime makes it re-optimise and reload every open page mid-run, which broke
 * shard 3 on develop (route-bt-label-icon, upload-feedback, usb). This keeps vite.config.ts in step with src/sw.ts.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'

const root = resolve(__dirname, '../..')
const read = (p: string) => readFileSync(resolve(root, p), 'utf8')

const include = (() => {
  const m = /optimizeDeps:\s*\{[\s\S]*?include:\s*\[([^\]]*)\]/.exec(read('vite.config.ts'))
  return m ? [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]) : []
})()

describe('e2e dependency pre-bundling (KAN-9149)', () => {
  it('includes every bare package src/sw.ts imports', () => {
    const imports = [...read('src/sw.ts').matchAll(/from '([^.'][^']*)'/g)].map(m => m[1])
    expect(imports.length).toBeGreaterThan(0)
    for (const pkg of imports) expect(include, pkg).toContain(pkg)
  })

  it('includes workbox-window, which virtual:pwa-register loads', () => {
    expect(include).toContain('workbox-window')
  })
})
