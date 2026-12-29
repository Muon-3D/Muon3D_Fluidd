/// <reference types="vitest" />

import { defineConfig, searchForWorkspaceRoot, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue2'
import { VitePWA } from 'vite-plugin-pwa'
import Components from 'unplugin-vue-components/vite'
import { VuetifyResolver } from 'unplugin-vue-components/resolvers'
import path from 'path'
import content from '@originjs/vite-plugin-content'
import monacoEditorPluginModule from 'vite-plugin-monaco-editor'
import checker from 'vite-plugin-checker'
import version from './vite.config.inject-version'
import startup, { offlineSet } from './vite.config.startup'
import dns from 'dns/promises'
import { cpSync, readFileSync, realpathSync } from 'fs'
import { controlEntry } from './scripts/control-entry.mjs'
import { muonLinkWeb } from './tools/muon-link-web'
import { onlyUsedUtilities } from './vite.config.utility-css'

// Control must mount without waiting for either of the shared assets.
const inlineControlHeader: Plugin = {
  name: 'inline-control-header',
  transformIndexHtml: {
    order: 'pre',
    handler (html, context) {
      if (path.resolve(context.filename) !== path.resolve(__dirname, 'index.html')) return html
      const asset = (name: string) => readFileSync(path.join(__dirname, 'public/img/muon/v1', name), 'utf8')
      return controlEntry(html)
        .replace('<script src="/img/muon/v1/muon3d.theme.js"></script>', () => `<script>${asset('muon3d.theme.js')}</script>`)
        .replace('<link rel="stylesheet" href="/img/muon/v1/header.css">', () => `<style>${asset('header.css')}</style>`)
    }
  }
}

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

// The banner's scene (KAN-9889) is loaded at run time from /vendor/muon3d-scenes/, outside the bundle graph, so the
// build copies the pinned release beside the app: the scene code and the contours stills, not the other families.
function copyScenes (): Plugin {
  let outDir = path.resolve(__dirname, 'dist')
  return {
    name: 'muon3d-copy-scenes',
    apply: 'build',
    configResolved (config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    closeBundle () {
      const from = path.join(__dirname, 'vendor/muon3d-scenes')
      cpSync(from, path.join(outDir, 'vendor/muon3d-scenes'), {
        recursive: true,
        // Only what the banner loads: the runtime, the contours scene and its banner stills (no paintings, no
        // other families' scenes or stills).
        filter: src => {
          const rel = path.relative(from, src).replace(/\\/g, '/')
          if (rel === '' || rel === 'stills' || rel === 'stills/contours') return true
          if (rel.startsWith('stills/')) return /^stills\/contours\/banner-show-(dark|light)\.webp$/.test(rel)
          if (rel.startsWith('assets')) return false
          return !/^scene-/.test(rel) || rel === 'scene-contours.js'
        }
      })
    }
  }
}

const MDNS_NAME = 'muon-m1-serialnumberhere.local'

// Rollup needs a separate frame for tree-shaking. Vite dev would serve 17 MB of icons and inline source map.
const frameIcons = '@mdi/js/mdi.js?frame'

export default defineConfig(async ({ command, mode }) => {
  const testing = mode === 'test' || !!process.env.VITEST
  // The e2e harness (E2E=1): one vite per worktree and port, see e2e/ports.ts.
  const e2e = process.env.E2E === '1'
  // only resolve when `vite serve` (dev mode)
  let deviceIP = '192.168.55.112'
  if (command === 'serve' && !testing) {
    try {
      const { address } = await dns.lookup(MDNS_NAME)
      deviceIP = address
      console.log(`[vite] resolved ${MDNS_NAME} → ${deviceIP}`)
    } catch (e) {
      console.warn(`[vite] DNS lookup failed for ${MDNS_NAME}, falling back to ${deviceIP}`)
    }
  }

  return {
  plugins: [
    inlineControlHeader,
    muonLinkWeb(),
    copyScenes(),
    VitePWA({
      srcDir: 'src',
      filename: 'sw.ts',
      strategies: 'injectManifest',
      includeAssets: [
        '**/*.svg',
        '**/*.png',
        '**/*.ico',
        'editor.theme.json'
      ],
      injectManifest: {
        globPatterns: [
          '**/*.{js,css,html,ttf,woff,woff2,wasm,glb,jpg,jpeg,png,svg,webp,ico,json}'
        ],
        // The Bluetooth client's wasm (3 MB) is in the set: without it a
        // laptop with no internet cannot pair over Bluetooth at all (KAN-5101).
        maximumFileSizeToCacheInBytes: 4 * 1024 ** 2,
        manifestTransforms: [offlineSet()]
      },
      manifest: {
        name: 'Muon3D',
        short_name: 'Muon3D',
        description: 'The web interface for your Muon3D printer',
        theme_color: '#141414',
        background_color: '#141414',
        icons: [
          {
            src: 'img/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'img/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: 'img/icons/icon-maskable-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable'
          },
          {
            src: 'img/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ],
        shortcuts: [
          {
            name: 'Configuration',
            url: '/configure',
            icons: [
              {
                src: 'img/icons/icon-192.png',
                sizes: '192x192',
                type: 'image/png'
              }
            ]
          },
          {
            name: 'Settings',
            url: '/settings',
            icons: [
              {
                src: 'img/icons/icon-192.png',
                sizes: '192x192',
                type: 'image/png'
              }
            ]
          }
        ]
      },
      devOptions: {
        enabled: true,
        type: 'module',
        navigateFallback: 'index.html'
      }
    }),
    vue(),
    version(),
    startup(),
    content(),
    monacoEditorPlugin({
      languageWorkers: ['editorWorkerService', 'json', 'css']
    }),
    // Vitest runs after the separate type-check; do not start another
    // compiler alongside its workers.
    // Not under e2e (Playwright): its overlay would sit over the page and take the clicks;
    // type errors are npm run type-check's and CI's.
    !testing && !process.env.E2E && checker({
      vueTsc: {
        tsconfigPath: path.resolve(__dirname, './tsconfig.app.json')
      }
    }),
    Components({
      dts: true,
      dirs: [
        'src/components/common',
        'src/components/layout',
        'src/components/ui'
      ],
      resolvers: [
        VuetifyResolver()
      ]
    })
  ],

  css: {
    // Builds only: a class typed while the dev server runs must show at once.
    postcss: { plugins: command === 'build' ? [onlyUsedUtilities()] : [] },
    preprocessorOptions: {
      css: { charset: false },
      scss: {
        // sass is pinned at 1.32, which has no modern API (Vite 6 default)
        api: 'legacy',
        additionalData: '@import "@/scss/variables";\n'
      },
      sass: {
        api: 'legacy',
        additionalData: '@import "@/scss/variables.scss"\n'
      }
    }
  },

  // VITE_MODELS_URL: the model service's address; VITE_MODELS_AUDIENCE: what its
  // assertions are addressed to (services/library/transport.ts).
  envPrefix: ['VUE_', 'VITE_'],

  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(__dirname, './src') },
      ...(command === 'serve' ? [{ find: frameIcons, replacement: '@mdi/js' }] : []),
      // One Vue for everyone. A package that asks for it with require() is given another file than one that imports it,
      // so the main file carried the whole of Vue twice (KAN-13770).
      ...(testing ? [] : [{ find: /^vue$/, replacement: 'vue/dist/vue.runtime.esm.js' }])
    ]
  },

  test: {
    globals: true,
    pool: 'threads',
    maxWorkers: 1,
    minWorkers: 1,
    environment: 'jsdom',
    setupFiles: [
      './tests/unit/setup.ts'
    ],
    alias: [
      { find: /^vue$/, replacement: 'vue/dist/vue.runtime.common.js' }
    ]
  },

  // Absolute: Fluidd routes by path, so a page at /boxwood-367a/jobs must
  // still load /assets/…, not /boxwood-367a/assets/….
  base: '/',

  // Under e2e, vite must never reload the page mid-test:
  // - its dependency cache is per run, not node_modules/.vite, which every
  //   worktree shares through the node_modules junction, so another run's
  //   re-optimise can't reload this one;
  // - every page's imports are scanned up front, so opening a lazily loaded
  //   route (Console, History…) can't find a new dependency and reload;
  // - no HMR, so an edit while tests run doesn't reload them either.
  ...(e2e ? { cacheDir: `.vite-e2e/${process.env.E2E_PORT || '8090'}` } : {}),
  optimizeDeps: {
    // Scan the bare package only. An entry under the alias itself would put '?' in the optimized filename.
    ...(command === 'serve' ? { exclude: [frameIcons] } : {}),
    // Workers are entries too: no page imports parseGcode.worker.ts, so its shlex was only found when the
    // first test opened a file, which re-optimised and reloaded every open page (KAN-4976).
    ...(e2e ? {
      entries: ['index.html', 'src/**/*.vue', 'src/workers/*.ts'],
      // The dev service worker (src/sw.ts) and virtual:pwa-register load workbox at runtime, and the scan can't
      // see through either. Without these, the first page that registers the worker re-optimised and reloaded
      // every open page mid-run; a spec that had imported src/ itself then held a second Vue with no $socket
      // (KAN-9149, route-bt-label-icon, upload-feedback, usb on shard 3).
      include: ['workbox-precaching', 'workbox-core', 'workbox-routing', 'workbox-strategies', 'workbox-expiration', 'workbox-recipes', 'workbox-window']
    } : {})
  },

  build: {
    // Only the printer release job needs this inventory. Hosted builds must not
    // expose source paths through a publicly served .vite/manifest.json.
    manifest: process.env.PRINTER_ZIP_VERIFY === '1'
  },

  server: {
    hmr: !testing && !e2e,
    // A worktree's node_modules can be a junction to another checkout's; vite
    // serves only from the workspace, so under e2e it must also allow where
    // node_modules really is (fonts and the like load from there).
    ...(e2e ? { fs: { allow: [searchForWorkspaceRoot(process.cwd()), realpathSync('node_modules')] } } : {}),
    host: '0.0.0.0',
    port: 8080,
    // proxy: {
    //     '/websocket': {
    //       target: `ws://${deviceIP}:7125`,
    //       ws: true,
    //       changeOrigin: true,
    //     },
    //     // SK‐daemon WS
    //     '/ws': {
    //       target: `ws://${deviceIP}:5000`,
    //       ws: true,
    //       changeOrigin: true,
    //     },
    //     // HTTP APIs
    //     '/server': {
    //       target: `http://${deviceIP}:7125`,
    //       changeOrigin: true,
    //     },
    //     '/printer': {
    //       target: `http://${deviceIP}:7125`,
    //       changeOrigin: true,
    //     },
    //   '/aux': {
    //     target: `http://${deviceIP}:6789`,
    //     changeOrigin: true,
    //     rewrite: (path) => path.replace(/^\/aux/, ''),
    //   },
    // }
  }
}})
