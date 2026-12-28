/** @vitest-environment node */
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import { compactEditorWorkers } from '../../../vite.config.editor'

it('shrinks only the production editor workers and keeps their notices and messages', async () => {
  const out = await mkdtemp(join(tmpdir(), 'editor-output-'))
  const dir = join(out, 'monacoeditorwork')
  try {
    await mkdir(dir)
    const source = `/*! keep this notice */
      // local build path
      self.onmessage = function (event) {
        const textToSendBackToTheEditor = event.data.text
        self.postMessage({ text: textToSendBackToTheEditor })
      }`
    const worker = join(dir, 'editor.worker.bundle.js')
    const other = join(dir, 'other.js')
    await writeFile(worker, source)
    await writeFile(other, source)
    await compactEditorWorkers(out)
    const code = await readFile(worker, 'utf8')
    expect(code.length).toBeLessThan(source.length)
    expect(code).toContain('/*! keep this notice */')
    expect(code).not.toContain('local build path')
    expect(await readFile(other, 'utf8')).toBe(source)
    const messages: unknown[] = []
    const self = { postMessage: (message: unknown) => messages.push(message) }
    runInNewContext(code, { self })
    runInNewContext('self.onmessage({ data: { text: "ready" } })', { self })
    expect(messages).toEqual([{ text: 'ready' }])
  } finally {
    await rm(out, { recursive: true })
  }
})
