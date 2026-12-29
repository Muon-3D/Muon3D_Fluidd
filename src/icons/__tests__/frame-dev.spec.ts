/** @vitest-environment node */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, loadConfigFromFile } from 'vite'
import { expect, it } from 'vitest'

it('serves the frame icons from the same optimized dependency as the page icons', async () => {
  const loaded = await loadConfigFromFile({ command: 'serve', mode: 'development' })
  // Just the app's resolver, without its watchers, workers or the shared dependency cache.
  const cacheDir = mkdtempSync(join(tmpdir(), 'frame-icons-'))
  const server = await createServer({
    configFile: false,
    resolve: loaded!.config.resolve,
    cacheDir,
    server: { middlewareMode: true, ws: false, watch: null, preTransformRequests: false },
    optimizeDeps: { ...loaded!.config.optimizeDeps, entries: ['src/globals.ts', 'src/icons/more.ts'] }
  })
  try {
    const frame = await server.transformRequest('/src/globals.ts')
    const page = await server.transformRequest('/src/icons/more.ts')
    const icons = page!.code.match(/from "([^"]*\/deps\/@mdi_js\.js[^"]*)"/)
    expect(icons).toBeTruthy()
    expect(frame!.code).toContain(icons![0])
    expect((await server.transformRequest(icons![1]))?.code).toContain('mdiCheck')
  } finally {
    await server.close()
    rmSync(cacheDir, { recursive: true })
  }
})
