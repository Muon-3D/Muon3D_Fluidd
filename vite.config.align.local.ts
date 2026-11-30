// Local only (untracked): align-control's preview. Control on :8152 against
// its own mock printer on :7152, with its own Vite cache (node_modules is a
// junction shared with other worktrees, so the default cache is shared too).
import fs from 'node:fs'
import base from './vite.config'

const MOCK = process.env.ALIGN_MOCK_PORT || '7152'

export default async (env: any) => {
  const config: any = await (typeof base === 'function' ? (base as any)(env) : base)
  config.cacheDir = '.vite-align-cache'
  config.plugins = [...(config.plugins ?? []), {
    name: 'align-preview-config',
    configureServer (server: any) {
      server.middlewares.use('/config.json', (_req: any, res: any) => {
        const json = JSON.parse(fs.readFileSync('public/config.json', 'utf8'))
        json.blacklist = [...(json.blacklist ?? []), 'localhost', '127.0.0.1']
        json.endpoints = [`http://localhost:${MOCK}`]
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(json))
      })
    }
  }]
  return config
}
