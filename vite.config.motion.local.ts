// Local only (untracked): the design-motion preview. Control on :8141 against
// its own mock printer on :7141, so it never shares another run's mock.
import fs from 'node:fs'
import base from './vite.config'

const MOCK = process.env.MOTION_MOCK_PORT || '7141'

export default async (env: any) => {
  const config: any = await (typeof base === 'function' ? (base as any)(env) : base)
  config.plugins = [...(config.plugins ?? []), {
    name: 'motion-preview-config',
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
