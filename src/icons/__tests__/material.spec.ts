/** @vitest-environment node */
import { resolve } from 'node:path'
import { mdiCheck, mdiFolderUpload, mdiWifiStrength4Lock } from '@mdi/js'
import { build } from 'vite'
import { expect, it } from 'vitest'

it('keeps page-only Material paths out of the frame in the built app', async () => {
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      rollupOptions: {
        input: { frame: resolve(__dirname, '../../globals.ts'), more: resolve(__dirname, '../more.ts') },
        preserveEntrySignatures: 'strict'
      }
    }
  })
  if (Array.isArray(result) || !('output' in result)) throw new Error('Expected an in-memory build')
  const scripts = result.output.filter(file => file.type === 'chunk')
  const frame = scripts.find(chunk => chunk.name === 'frame')!
  const early = scripts.filter(chunk => chunk === frame || frame.imports.includes(chunk.fileName)).map(chunk => chunk.code).join('')
  const all = scripts.map(chunk => chunk.code).join('')
  expect(early).toContain(mdiCheck)
  for (const path of [mdiFolderUpload, mdiWifiStrength4Lock]) {
    expect(all).toContain(path)
    expect(early.includes(path)).toBe(false)
  }
})
