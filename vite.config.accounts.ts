import { defineConfig, searchForWorkspaceRoot, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue2'
import path from 'path'
import { cpSync, existsSync, readFileSync, realpathSync, renameSync } from 'fs'
import { readFile } from 'fs/promises'
import { accountsStyles } from './vite.config.accounts-css'

const pkg = JSON.parse(
  readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')
) as { version: string }

const release = `${pkg.version}-${(process.env.GITHUB_SHA ?? 'dev').slice(0, 7)}`
const scenesPath = '/vendor/muon3d-scenes'
const scenesDir = path.join(__dirname, scenesPath)
const sceneTypes = new Map([
  ['.js', 'text/javascript'],
  ['.webp', 'image/webp'],
  ['.png', 'image/png'],
  ['.json', 'application/json'],
  ['.md', 'text/plain']
])

function accountsEntryPlugin (): Plugin {
  let outDir = path.resolve(__dirname, 'dist-accounts')

  return {
    name: 'muon3d-accounts-entry',
    configResolved (config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    configureServer (server) {
      // Serve the pinned release as-is, including its browser-resolved dynamic imports.
      const manifest = JSON.parse(readFileSync(path.join(scenesDir, 'VENDORED.json'), 'utf8')) as {
        files: Record<string, string>
      }
      const sceneFiles = new Set([...Object.keys(manifest.files), 'VENDORED.json'])
      server.middlewares.use(scenesPath, (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next()
        const file = req.url?.split('?')[0].slice(1) ?? ''
        const contentType = sceneTypes.get(path.extname(file))
        if (!sceneFiles.has(file) || !contentType) {
          res.statusCode = 404
          res.end()
          return
        }
        void readFile(path.join(scenesDir, file)).then(bytes => {
          res.setHeader('Content-Type', contentType)
          res.setHeader('Content-Length', bytes.length)
          res.end(bytes)
        }, next)
      })

      server.middlewares.use((req, _res, next) => {
        const url = req.url ?? '/'
        const queryIdx = url.indexOf('?')
        const pathname = queryIdx === -1 ? url : url.slice(0, queryIdx)
        const query = queryIdx === -1 ? '' : url.slice(queryIdx)
        const isAsset =
          pathname.startsWith('/@') ||
          pathname.startsWith('/src/') ||
          pathname.startsWith('/node_modules/') ||
          pathname.startsWith('/accounts/') ||
          pathname.startsWith('/fonts/') ||
          pathname.startsWith('/v1/') ||
          pathname.startsWith('/oauth/') ||
          pathname.startsWith('/.well-known/') ||
          /\.[a-z0-9]+$/i.test(pathname)
        if (!isAsset) {
          req.url = `/accounts.html${query}`
        }
        next()
      })
    },
    closeBundle () {
      const from = path.join(outDir, 'accounts.html')
      const to = path.join(outDir, 'index.html')
      if (existsSync(from)) {
        renameSync(from, to)
        // Preserve the scene release's runtime import URLs and keep it outside the accounts chunk graph.
        cpSync(
          scenesDir,
          path.join(outDir, scenesPath),
          { recursive: true }
        )
      }
    }
  }
}

// Vite's manifest has the output graph. Rollup supplies the source IDs for the budget audit.
function accountsBudgetMetadata (): Plugin {
  return {
    name: 'muon3d-accounts-budget-metadata',
    apply: 'build',
    generateBundle (_options, bundle) {
      const modules: Record<string, string[]> = {}
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue
        modules[output.fileName] = output.moduleIds.map(id =>
          (path.isAbsolute(id) ? path.relative(__dirname, id) : id).replace(/\\/g, '/')
        )
      }
      this.emitFile({
        type: 'asset',
        fileName: '.vite/accounts-budget.json',
        source: JSON.stringify({ release, chunkModules: modules })
      })
    }
  }
}

export default defineConfig(() => {
  const e2e = process.env.E2E === '1'

  return {
    plugins: [
      vue(),
      accountsEntryPlugin(),
      accountsBudgetMetadata()
    ],

    define: {
      'import.meta.env.VITE_RELEASE': JSON.stringify(release),
      'import.meta.env.VITE_ACCOUNTS_E2E': JSON.stringify(e2e)
    },

    css: {
      postcss: { plugins: [accountsStyles()] },
      preprocessorOptions: {
        css: { charset: false },
        scss: {
          // sass is pinned at 1.32, which has no modern API (Vite 6 default)
          api: 'legacy'
        }
      }
    },

    envPrefix: ['VUE_', 'VITE_'],

    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src')
      }
    },

    base: '/',

    ...(e2e
      ? {
          cacheDir: `.vite-e2e/${process.env.E2E_ACCOUNTS_HOST_PORT || '8093'}`
        }
      : {}),

    build: {
      outDir: 'dist-accounts',
      minify: 'terser',
      terserOptions: { compress: { passes: 2 } },
      manifest: true,
      // ARCH 11 sets font-src 'self': never inline small font subsets as data: URIs.
      assetsInlineLimit: 0,
      rollupOptions: {
        input: path.resolve(__dirname, 'accounts.html'),
        output: {
          // Group the shared helpers by task. Each separate chunk also costs
          // a preload entry in the initial script, even for people who never visit these pages.
          manualChunks (id) {
            // Keep Vue in the entry when grouping the components that use it.
            if (id.endsWith('/accounts.html')) return 'accounts'
            if (/\/src\/accounts\/ui\/A(Button|Icon|Menu)\.vue$/.test(id)) return 'shared-ui'
            if (/\/src\/accounts\/ui\/[^/]+\.vue$/.test(id)) return 'account-ui'
            if (/\/src\/accounts\/services\/(clients|providers|return|confirm|notices|passkey)\.ts$/.test(id)) return 'sign-in'
            if (/\/src\/accounts\/services\/(mail-apps|signup|reset|verify-email)\.ts$/.test(id)) return 'email'
          }
        }
      }
    },

    server: {
      hmr: !e2e,
      ...(e2e
        ? {
            fs: {
              allow: [searchForWorkspaceRoot(process.cwd()), realpathSync('node_modules')]
            }
          }
        : {}),
      host: '0.0.0.0',
      port: 8093
    }
  }
})
