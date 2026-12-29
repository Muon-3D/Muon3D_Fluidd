// This whole release, including this file, is copied by scripts/release-muon-header.mjs
// in Muon3D_Fluidd. Verify locally, without contacting another site at build or run time.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(import.meta.url)
export const root = dirname(dirname(here))
// Only the source site has a build-time page adapter. Never load target code.
const controlEntry = existsSync(join(root, 'accounts.html')) ? (await import('./control-entry.mjs')).controlEntry : null
export const files = [
  'src/services/suite/header.ts',
  'src/services/suite/muon-products.json',
  'src/services/suite/staff-products.json',
  'src/services/suite/theme.d.ts',
  'public/img/muon/v1/muon3d.theme.js',
  'public/img/muon/v1/header.css',
  'public/img/muon/v1/light.svg',
  'public/img/muon/v1/dark.svg'
]
export const release = '2cae37b1304dcd2c6dd40d4bd4783ecfad7a26ea5c117d7f88c86cbc1c530622'

export const react = 'src/services/suite/react.tsx'
export const adapter = 'c9805d579878a3156186ef97780295ccccf93de2a47c910748960656407cee44'
export const fingerprint = path => createHash('sha256').update(readFileSync(path)).digest('hex')
export function usesReact (site) {
  const pkg = [join(site, 'package.json'), join(site, '../package.json')].find(path => existsSync(path))
  if (!pkg) return false
  const manifest = JSON.parse(readFileSync(pkg, 'utf8'))
  return manifest.dependencies?.react || manifest.devDependencies?.react
}

export function digest (site) {
  const hash = createHash('sha256')
  for (const file of files) {
    const bytes = readFileSync(join(site, file))
    hash.update(file).update('\0').update(String(bytes.length)).update('\0').update(bytes)
  }
  return hash.digest('hex')
}

// Install assets are never part of the tab's header download. The printer and
// the slicer have distinct paths in their existing offline manifests.
export const installFiles = ['apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-192.png', 'icon-maskable-512.png']
export const installRelease = '6bbf784bc27bd637f6b924b3059bab0f755c52306edf3e7d8caeb4e4ae505485'
export function installDirectory (site) {
  if (existsSync(join(site, 'accounts.html'))) return 'public/img/icons'
  if (!existsSync(join(site, 'public/manifest.webmanifest'))) return null
  return existsSync(join(site, 'public/icons')) ? 'public/icons' : 'public/img/icons'
}
export function installDigest (dir) {
  const hash = createHash('sha256')
  for (const file of installFiles) hash.update(file).update(fingerprint(join(dir, file)))
  return hash.digest('hex')
}

// Reuse the existing file in each site's own licensed font bundle. The Slicer
// gets it from the locked design system when its dependencies are present.
export const wordmark = 'krona-one-latin-400-normal.woff2'
const fontDigest = 'e9d1d62518ebf3f92580236ad105a2cb737f25ae3119d228c84af4d12790a12e'
function checkFont (site) {
  const directories = ['public/fonts', 'src/assets/fonts', 'vendor/fonts', 'vendor/staff-ui/fonts', '../node_modules/@muon3d/design-system/web/fonts']
  const fonts = directories.map(folder => join(site, folder, wordmark)).filter(file => existsSync(file))
  if (!fonts.length && existsSync(join(site, '../muon-link-web.lock.json')) && !existsSync(join(site, '../node_modules'))) return
  if (!fonts.length || fonts.some(file => fingerprint(file) !== fontDigest)) throw Error('Missing or changed Krona One wordmark')
}

// Catch a partial merge that restores a superseded implementation alongside
// a perfectly valid release. Keep application-specific slot adapters separate.
const superseded = [
  'src/services/account/menu-model.ts', 'src/theme/theme.ts', 'src/accounts/views/account/AccountProducts.vue',
  'src/shell/SuiteSelector.tsx', 'src/shell/AccountMenu.tsx', 'src/shell/ProductSelector.tsx',
  'src/shell/account-menu.ts', 'src/shell/muon-products.ts', 'src/shell/suite.css',
  'src/v3/ProductSelector.tsx', 'src/v3/SuiteSelector.tsx', 'src/v3/muon-products.ts', 'src/v3/suite.css',
  'src/design/account-menu.ts', 'src/design/suite-products.ts', 'src/design/suite-selector.ts',
  'src/suite/header.css', 'src/ui/ProductSwitcher.tsx', 'src/ui/Account.tsx',
  'src/components/AccountButton.tsx', 'public/theme-init.js', 'public/favicon.ico', 'public/favicon.svg'
]

// Verify the normal entry points in both directions. A test run catches a
// removed build check and the build also catches a removed test check.
function checkCommands (site) {
  const local = existsSync(join(site, 'package.json'))
  if (!local && !existsSync(join(site, '../muon-link-web.lock.json'))) return
  const { scripts } = JSON.parse(readFileSync(join(site, local ? 'package.json' : '../package.json'), 'utf8'))
  if (!scripts) return
  const prefix = 'node ' + (local ? '' : 'web/') + 'scripts/check-muon-header.mjs && '
  const test = scripts.test === 'npm run test:unit' ? 'test:unit' : 'test'
  const builds = Object.keys(scripts).filter(key => scripts[key].includes('vite build'))
  for (const key of new Set([test, 'build', ...builds])) {
    if (!scripts[key]?.startsWith(prefix)) throw Error(key + ' must verify the shared header')
  }
}

export function check (site = root) {
  checkCommands(site)
  for (const path of superseded) if (existsSync(join(site, path))) throw Error('Superseded header file: ' + path)
  checkFont(site)
  const dir = installDirectory(site)
  if (dir && installDigest(join(site, dir)) !== installRelease) throw Error('Shared install icons changed')
  const manifest = join(site, 'public/manifest.webmanifest')
  if (existsSync(manifest)) {
    const launch = JSON.parse(readFileSync(manifest, 'utf8'))
    if (launch.background_color !== '#141414' || launch.theme_color !== '#141414') throw Error('Shared launch colour changed')
  }
  if (digest(site) !== release) throw Error('Shared header changed. Copy a complete release from Muon3D_Fluidd.')
  if (usesReact(site) && fingerprint(join(site, react)) !== adapter) throw Error('React header adapter changed')
  const pages = ['index.html']
  if (existsSync(join(site, 'accounts.html'))) pages.push('accounts.html')
  const extras = ['public/licences.html', 'public/404.html', 'public/privacy.html', 'public/embed.html', 'header-comparison.html']
  // If a return page is visible in a tab or popup, let its first-party
  // handoff start first. Hidden logout frames have no UI or theme script.
  const returns = new Map([
    ['public/oauth-callback.html', '<script src="/oauth-callback.js"></script>'],
    ['public/auth/callback.html', '<script src="callback.js"></script>'],
    ['auth/callback.html', '<script type="module" async src="/src/account/callback.ts"></script>']
  ])
  const otherPages = [...extras, ...returns.keys()].filter(file => existsSync(join(site, file)))
  for (const page of [...pages, ...otherPages]) {
    const source = readFileSync(join(site, page), 'utf8')
    const entry = site === root && page === 'index.html' && controlEntry ? controlEntry(source) : source
    const html = entry.replace(/<!--[\s\S]*?-->/g, '')
    const head = html.split(/<\/head>/i)[0]
    const handoff = returns.get(page)
    // Vite assembles the module in the head. Keeping its following visual
    // assets first in the body preserves that order in both source and build.
    const assets = handoff ? html : head
    const tags = assets.match(/<(?:link|script|style)\b[^>]*>/ig) || []
    if (handoff) {
      const [before, after] = head.split(handoff)
      if (after === undefined || !/<meta name="referrer" content="no-referrer"\s*\/?>/.test(before) ||
          tags.length !== 3 || tags.shift() + '</script>' !== handoff) {
        throw Error(page + ' must protect its handoff')
      }
    }
    const first = tags[0]
    if (first !== '<script src="/img/muon/v1/muon3d.theme.js">' ||
        (html.match(/muon3d\.theme\.js/g) || []).length !== 1 ||
        !assets.includes('<link rel="stylesheet" href="/img/muon/v1/header.css">') ||
        /<meta\b[^>]*name\s*=\s*["']?theme-color\b/i.test(head) ||
        /<link\b[^>]*rel\s*=\s*["']?(?:shortcut\s+|mask-)?icon\b/i.test(html) ||
        ((handoff || pages.includes(page)) && !/class="[^"]*\bmh-loading\b/.test(html))) {
      throw Error(page + ' must use the shared blocking head, stylesheet, loading mark and single tab icon')
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === here) {
  check()
  console.log('Shared header verified', release)
}
