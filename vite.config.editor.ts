import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { transformWithEsbuild, type Plugin } from 'vite'
import monacoEditorPluginModule from 'vite-plugin-monaco-editor'

// Fix for incorrect typings on vite-plugin-monaco-editor
const isObjectWithDefaultFunction = (module: unknown): module is { default: typeof monacoEditorPluginModule } => (
  module != null &&
  typeof module === 'object' &&
  'default' in module &&
  typeof module.default === 'function'
)

const monacoEditorPlugin = isObjectWithDefaultFunction(monacoEditorPluginModule)
  ? monacoEditorPluginModule.default
  : monacoEditorPluginModule

// The editor plugin copies its development bundles after Vite minifies the app.
// Work on the output copies only. Keep the public worker protocol and notices.
export async function compactEditorWorkers (outDir: string): Promise<void> {
  const workers = join(outDir, 'monacoeditorwork')
  for (const file of await readdir(workers)) {
    if (!file.endsWith('.worker.bundle.js')) continue
    const output = join(workers, file)
    const { code } = await transformWithEsbuild(await readFile(output, 'utf8'), file, {
      minifyWhitespace: true,
      minifyIdentifiers: true,
      legalComments: 'eof',
      sourcemap: false
    })
    await writeFile(output, code)
  }
}

export default function editor (): Plugin[] {
  return [
    monacoEditorPlugin({
      languageWorkers: ['editorWorkerService', 'json', 'css']
    }),
    {
      name: 'compact-editor-workers',
      apply: 'build',
      writeBundle: {
        order: 'post',
        sequential: true,
        async handler ({ dir }) {
          if (dir) await compactEditorWorkers(dir)
        }
      }
    }
  ]
}
