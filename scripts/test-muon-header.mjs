import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { buildSync, transformSync } from 'esbuild'
import { check, files, installFiles, root, wordmark } from './check-muon-header.mjs'
import { controlEntry } from './control-entry.mjs'

function pageSource (file) {
  const html = readFileSync(join(root, file), 'utf8')
  return file === 'index.html' ? controlEntry(html) : html
}

function copySiteFile (file, to) {
  if (file === 'index.html') writeFileSync(to, pageSource(file))
  else copyFileSync(join(root, file), to)
}

test('the head and React release match their editable source templates', async () => {
  const { adapter, fingerprint } = await import('./check-muon-header.mjs')
  assert.equal(fingerprint(join(root, 'scripts/templates/suite-react.tsx')), adapter)
  const source = readFileSync(join(root, 'scripts/templates/muon3d.theme.js'), 'utf8')
  assert.equal(readFileSync(join(root, 'public/img/muon/v1/muon3d.theme.js'), 'utf8'),
    transformSync(source, { minify: true, target: 'es2020' }).code)
})

test('the whole shared header, including both icon variants, stays below 12 kB gzip', () => {
  const compiled = buildSync({
    entryPoints: [join(root, 'src/services/suite/header.ts')],
    bundle: true, minify: true, write: false, format: 'esm', target: 'es2020'
  }).outputFiles[0].contents
  const assets = files.filter(file => file.startsWith('public/')).map(file => readFileSync(join(root, file)))
  const bytes = [compiled, ...assets].reduce((n, file) => n + gzipSync(file).byteLength, 0)
  console.log('Shared header gzip bytes', bytes)
  assert.ok(bytes < 12000)
})

// 12,050 and not 12,000: the account menu gained its Library row (also for
// signed-out visitors) and the products list gained Discover. The header is one
// shared file that loads with the page, so none of this can load later.
test('the bundled React entry with the same assets also fits in 12.05 kB gzip', () => {
  const compiled = buildSync({
    stdin: {
      contents: readFileSync(join(root, 'scripts/templates/suite-react.tsx'), 'utf8'),
      resolveDir: join(root, 'src/services/suite'), loader: 'tsx'
    },
    bundle: true, minify: true, write: false, format: 'esm', target: 'es2020', jsx: 'automatic', external: ['react']
  }).outputFiles[0].contents
  const assets = files.filter(file => file.startsWith('public/')).map(file => readFileSync(join(root, file)))
  const bytes = [compiled, ...assets].reduce((n, file) => n + gzipSync(file).byteLength, 0)
  console.log('React header gzip bytes', bytes)
  assert.ok(bytes < 12050)
})

test('a changed member of a release or a second icon declaration fails the site check', t => {
  const site = mkdtempSync(join(tmpdir(), 'muon-header-'))
  t.after(() => rmSync(site, { recursive: true }))
  for (const file of [...files, 'public/fonts/' + wordmark, 'index.html', 'accounts.html', ...installFiles.map(name => 'public/img/icons/' + name)]) {
    const path = join(site, file)
    mkdirSync(dirname(path), { recursive: true })
    copySiteFile(file, path)
  }
  check(site)
  for (const file of files) {
    const path = join(site, file)
    writeFileSync(path, '\n', { flag: 'a' })
    assert.throws(() => check(site), /Shared header changed/)
    copySiteFile(file, path)
  }
  const page = join(site, 'accounts.html')
  const html = readFileSync(page, 'utf8')
  for (const change of ['<meta name="theme-color" content="#fff">', '<link rel="icon" href="/stale.svg">', '<style></style>', '<script async></script>']) {
    writeFileSync(page, html.replace('<head>', '<head>' + change))
    assert.throws(() => check(site), /accounts.html/)
  }
})

test('the same wordmark supplies all touch and maskable sizes, outside the tab download', async t => {
  const { installDirectory } = await import('./check-muon-header.mjs')
  const dir = installDirectory(root)
  assert.equal(dir, 'public/img/icons')
  assert.deepEqual(installFiles, ['apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-192.png', 'icon-maskable-512.png'])
  const site = mkdtempSync(join(tmpdir(), 'muon-install-'))
  t.after(() => rmSync(site, { recursive: true }))
  for (const file of [...files, 'public/fonts/' + wordmark, 'index.html', 'accounts.html', ...installFiles.map(name => dir + '/' + name)]) {
    mkdirSync(dirname(join(site, file)), { recursive: true })
    copySiteFile(file, join(site, file))
  }
  check(site)
  const config = readFileSync(join(root, 'vite.config.ts'), 'utf8')
  for (const file of installFiles) {
    const size = Number(file.match(/(192|512)/)?.[1] || 180)
    const png = readFileSync(join(root, dir, file))
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [size, size])
    if (size !== 180) assert.ok(config.includes("src: 'img/icons/" + file + "'"))
    writeFileSync(join(site, dir, file), 'changed')
    assert.throws(() => check(site), /install icons/)
    copyFileSync(join(root, dir, file), join(site, dir, file))
  }
})

test('publishes a complete independent copy to a React site and rejects adapter drift', async t => {
  const { execFileSync } = await import('node:child_process')
  const { react } = await import('./check-muon-header.mjs')
  const site = mkdtempSync(join(tmpdir(), 'muon-site-'))
  t.after(() => rmSync(site, { recursive: true }))
  mkdirSync(join(site, 'public/fonts'), { recursive: true })
  copyFileSync(join(root, 'public/fonts', wordmark), join(site, 'public/fonts', wordmark))
  mkdirSync(join(site, 'public/icons'), { recursive: true })
  copySiteFile('index.html', join(site, 'index.html'))
  writeFileSync(join(site, 'package.json'), '{"dependencies":{"react":"*"}}')
  const manifest = join(site, 'public/manifest.webmanifest')
  writeFileSync(manifest, JSON.stringify({ background_color: '#141414', theme_color: '#141414' }))
  execFileSync(process.execPath, [join(root, 'scripts/release-muon-header.mjs'), site])
  check(site)
  for (const name of installFiles) {
    assert.deepEqual(readFileSync(join(site, 'public/icons', name)), readFileSync(join(root, 'public/img/icons', name)))
  }
  const original = readFileSync(manifest)
  writeFileSync(manifest, JSON.stringify({ background_color: '#141414', theme_color: '#000' }))
  assert.throws(() => check(site), /launch colour/)
  writeFileSync(manifest, original)
  writeFileSync(join(site, react), 'changed')
  assert.throws(() => check(site), /React header adapter/)
})

test('normal tests and every production or preview build verify the release first', t => {
  const site = mkdtempSync(join(tmpdir(), 'muon-scripts-'))
  t.after(() => rmSync(site, { recursive: true }))
  for (const file of [...files, 'index.html', 'public/fonts/' + wordmark]) {
    mkdirSync(dirname(join(site, file)), { recursive: true })
    copySiteFile(file, join(site, file))
  }
  const pkg = join(site, 'package.json')
  const scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts
  for (const command of ['build', 'build:accounts', 'build:staging', 'v3:build', 'test:unit']) {
    writeFileSync(pkg, JSON.stringify({ scripts: { ...scripts, [command]: command === 'test:unit' ? 'vitest' : 'vite build' } }))
    assert.throws(() => check(site), /must verify the shared header/)
  }
  writeFileSync(pkg, JSON.stringify({ scripts }))
  check(site)
})

test('a read-only comparison rejects even a locally re-pinned older release and service contract', async t => {
  const { execFileSync, spawnSync } = await import('node:child_process')
  const { digest, fingerprint, release } = await import('./check-muon-header.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'muon-audit-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const site = join(dir, 'web')
  const service = join(dir, 'service')
  mkdirSync(join(site, 'public/fonts'), { recursive: true })
  copyFileSync(join(root, 'public/fonts', wordmark), join(site, 'public/fonts', wordmark))
  copySiteFile('index.html', join(site, 'index.html'))
  mkdirSync(join(service, 'crates/muon-console'), { recursive: true })
  writeFileSync(join(service, 'crates/muon-console/Cargo.toml'), '')
  const tool = join(root, 'scripts/release-muon-header.mjs')
  const compare = () => spawnSync(process.execPath, [tool, '--check', site, service], { encoding: 'utf8', cwd: dir })
  execFileSync(process.execPath, [tool, site, service])
  assert.equal(compare().status, 0)
  const verify = join(site, 'scripts/check-muon-header.mjs')
  const source = join(root, 'scripts/check-muon-header.mjs')
  writeFileSync(verify, '\n', { flag: 'a' })
  assert.match(compare().stderr, /verifier/)
  copyFileSync(source, verify)
  const header = join(site, files[0])
  writeFileSync(header, '// local change\n', { flag: 'a' })
  const drift = digest(site)
  writeFileSync(verify, readFileSync(source, 'utf8').replace(release, drift))
  execFileSync(process.execPath, [verify])
  assert.match(compare().stderr, /Shared header changed/)
  assert.equal(digest(site), drift)
  execFileSync(process.execPath, [tool, site])
  assert.equal(compare().status, 0)
  const contract = join(service, 'crates/muon-console/contracts/staff-products.json')
  writeFileSync(contract + '.sha256', 'wrong')
  assert.match(compare().stderr, /product grants/)
  writeFileSync(contract, '[]')
  writeFileSync(contract + '.sha256', fingerprint(contract) + '\n')
  assert.match(compare().stderr, /product grants/)
  assert.equal(readFileSync(contract, 'utf8'), '[]')
})

test('rejects a change of wordmark font even outside the shared directory', t => {
  const site = mkdtempSync(join(tmpdir(), 'muon-wordmark-'))
  t.after(() => rmSync(site, { recursive: true }))
  const font = 'public/fonts/krona-one-latin-400-normal.woff2'
  for (const file of [...files, 'index.html', font]) {
    mkdirSync(dirname(join(site, file)), { recursive: true })
    copySiteFile(file, join(site, file))
  }
  check(site)
  writeFileSync(join(site, font), 'replaced')
  assert.throws(() => check(site), /Krona One/)
})

test('standalone notices, error pages and the comparison use the same first script and icon', t => {
  const site = mkdtempSync(join(tmpdir(), 'muon-extra-page-'))
  t.after(() => rmSync(site, { recursive: true }))
  for (const file of [...files, 'index.html', 'public/fonts/' + wordmark]) {
    mkdirSync(dirname(join(site, file)), { recursive: true })
    copySiteFile(file, join(site, file))
  }
  const notice = readFileSync(join(root, 'public/licences.html'), 'utf8')
  for (const page of ['public/licences.html', 'public/404.html', 'public/privacy.html', 'public/embed.html', 'header-comparison.html']) {
    const name = join(site, page)
    writeFileSync(name, '<!doctype html><head><link rel="icon" href="/old.svg"></head>')
    assert.throws(() => check(site), /must use the shared/)
    writeFileSync(name, notice)
    check(site)
  }
  assert.match(notice, /color:\s*var\(--mh-ink\)/)
  assert.match(notice, /<h1>Licences<\/h1>/)
})

test('the account service and all sites use one list of product grants', async t => {
  const policy = 'src/services/suite/staff-products.json'
  assert.ok(files.includes(policy))
  const rules = JSON.parse(readFileSync(join(root, policy), 'utf8'))
  assert.deepEqual(rules.map(p => p.id), ['fleet', 'admin', 'observability'])
  const service = mkdtempSync(join(tmpdir(), 'muon-service-'))
  t.after(() => rmSync(service, { recursive: true }))
  mkdirSync(join(service, 'crates/muon-console'), { recursive: true })
  writeFileSync(join(service, 'crates/muon-console/Cargo.toml'), '')
  const path = join(service, 'crates/muon-console/contracts/staff-products.json')
  const { execFileSync } = await import('node:child_process')
  const { fingerprint } = await import('./check-muon-header.mjs')
  execFileSync(process.execPath, [join(root, 'scripts/release-muon-header.mjs'), service])
  assert.equal(fingerprint(path), fingerprint(join(root, policy)))
  assert.equal(readFileSync(path + '.sha256', 'utf8').trim(), fingerprint(path))
  writeFileSync(path, '{}')
  assert.notEqual(readFileSync(path + '.sha256', 'utf8').trim(), fingerprint(path))
})

test('both tab icons draw one outline in the approved light and dark colours', () => {
  const path = readFileSync(join(root, 'scripts/templates/wordmark.path'), 'utf8').trim()
  assert.match(path, /^M51\.2 449\.9L76\.4 449\.9L121\.5 495\.2/)
  assert.match(path, /^[MLlQqvhZ\d. -]+$/)
  for (const [scheme, ground, ink] of [['dark', '#101719', '#80D6D1'], ['light', '#FFFFFF', '#1E7F79']]) {
    const svg = readFileSync(join(root, 'public/img/muon/v1/' + scheme + '.svg'), 'utf8')
    assert.equal(svg.match(/<path /g)?.length, 1)
    assert.equal(svg.match(/ d="([^"]+)"/)?.[1], path)
    assert.ok(svg.includes('viewBox="0 0 1024 1024"'))
    assert.ok(svg.includes('<rect width="1024" height="1024" fill="' + ground + '"/>'))
    assert.ok(svg.includes('<path fill="' + ink + '" fill-rule="evenodd"'))
    assert.doesNotMatch(svg, /href|script|foreignObject|<text/)
  }
})

test('the first session check pulls in no menu renderer, product list or drawings', () => {
  const { inputs } = buildSync({
    absWorkingDir: root,
    entryPoints: ['src/services/muon-cloud/deletion.ts'],
    alias: { '@': join(root, 'src') },
    bundle: true, write: false, metafile: true, format: 'esm', target: 'es2020', external: ['vue']
  }).metafile
  assert.deepEqual(Object.keys(inputs).filter(path => path.startsWith('src/services/suite/')), [])
})

test('the installed launch screen uses the same neutral ground and the page owns the active tint', () => {
  const config = readFileSync(join(root, 'vite.config.ts'), 'utf8')
  assert.ok(config.includes("theme_color: '#141414'"))
  assert.ok(config.includes("background_color: '#141414'"))
  for (const file of ['index.html', 'accounts.html']) {
    assert.doesNotMatch(pageSource(file), /<meta[^>]*theme-color/i)
  }
})

test('a second local selector, account menu, preference writer or root tab icon fails the release check', t => {
  const site = mkdtempSync(join(tmpdir(), 'muon-owners-'))
  t.after(() => rmSync(site, { recursive: true }))
  for (const file of [...files, 'index.html', 'public/fonts/' + wordmark]) {
    mkdirSync(dirname(join(site, file)), { recursive: true })
    copySiteFile(file, join(site, file))
  }
  check(site)
  for (const second of ['src/theme/theme.ts', 'src/shell/AccountMenu.tsx', 'src/v3/ProductSelector.tsx',
    'src/design/suite-selector.ts', 'src/components/AccountButton.tsx', 'src/ui/ProductSwitcher.tsx',
    'src/services/account/menu-model.ts', 'src/accounts/views/account/AccountProducts.vue', 'public/favicon.ico', 'public/favicon.svg']) {
    const stale = join(site, second)
    mkdirSync(dirname(stale), { recursive: true })
    writeFileSync(stale, 'another owner')
    assert.throws(() => check(site), /superseded/i)
    rmSync(stale)
  }
})

test('install art has a dark field, including inside the safe margins', async () => {
  const { inflateSync } = await import('node:zlib')
  for (const file of installFiles) {
    const png = readFileSync(join(root, 'public/img/icons', file))
    const width = png.readUInt32BE(16)
    // Non-interlaced RGB. The field above the wordmark is one solid colour.
    assert.deepEqual([...png.subarray(24, 29)], [8, 2, 0, 0, 0])
    const blocks = []
    for (let i = 8; i < png.length;) {
      const length = png.readUInt32BE(i)
      if (png.toString('ascii', i + 4, i + 8) === 'IDAT') blocks.push(png.subarray(i + 8, i + 8 + length))
      i += length + 12
    }
    const raw = inflateSync(Buffer.concat(blocks))
    const ground = Buffer.from([0x10, 0x17, 0x19])
    assert.deepEqual(raw.subarray(1, 4), ground, file)
    // Repeated single-colour rows are encoded as zero deltas after the
    // first pixel with Sub, after the first line with Up or Paeth.
    for (let y = 1; y < width / 3; y++) {
      const i = (width * 3 + 1) * y
      const filter = raw[i]
      assert.ok(filter <= 4)
      const deltas = raw.subarray(i + 4, i + 1 + width * 3)
      assert.ok(deltas.every((value, x) => value === (filter ? 0 : ground[x % 3])), file)
    }
  }
})

test('both shortcuts reuse an installed wordmark and ship no old tiles', () => {
  const config = readFileSync(join(root, 'vite.config.ts'), 'utf8')
  const icons = config.split('shortcuts: [')[1].split('devOptions:')[0]
  assert.equal(icons.match(/src: 'img\/icons\/icon-192\.png',\s+sizes: '192x192'/g)?.length, 2)
  for (const name of ['configuration', 'settings']) {
    assert.throws(() => readFileSync(join(root, 'public/img/icons/shortcut-' + name + '-96x96.png')), { code: 'ENOENT' })
  }
})

test('the Accounts budget includes head and body assets once alongside the module graph', async () => {
  const { addPageAssets } = await import('./accounts-page-assets.mjs')
  const js = new Set(['assets/accounts.js'])
  const css = new Set(['assets/accounts.css'])
  addPageAssets(readFileSync(join(root, 'accounts.html'), 'utf8')
    .replace('/src/accounts/main.ts', '/assets/accounts.js') +
    '<link href="./assets/accounts.css?x" rel="stylesheet"><link rel="modulepreload" href="/preload.js">', js, css)
  assert.deepEqual(js, new Set(['assets/accounts.js', 'img/muon/v1/muon3d.theme.js', 'accounts/theme-boot.js', 'preload.js']))
  assert.deepEqual(css, new Set(['assets/accounts.css', 'img/muon/v1/header.css']))
  assert.throws(() => addPageAssets('<script src="//external.invalid/lib.js"></script>', js, css), /external/i)
})

test('visible sign-in returns start their own handoff before the loading UI, without a referrer', t => {
  const site = mkdtempSync(join(tmpdir(), 'muon-redirect-'))
  t.after(() => rmSync(site, { recursive: true }))
  for (const file of [...files, 'index.html', 'public/fonts/' + wordmark]) {
    mkdirSync(dirname(join(site, file)), { recursive: true })
    copySiteFile(file, join(site, file))
  }
  const meta = '<meta name="referrer" content="no-referrer">'
  const head = '<script src="/img/muon/v1/muon3d.theme.js"></script><link rel="stylesheet" href="/img/muon/v1/header.css">'
  for (const [page, code] of [
    ['public/oauth-callback.html', '<script src="/oauth-callback.js"></script>'],
    ['public/auth/callback.html', '<script src="callback.js"></script>'],
    ['auth/callback.html', '<script type="module" async src="/src/account/callback.ts"></script>']
  ]) {
    const path = join(site, page)
    mkdirSync(dirname(path), { recursive: true })
    const write = assets => writeFileSync(path, '<head>' + assets + '</head><body><div class="mh-loading mh-page"></div></body>')
    for (const stale of [meta + code, code + head, meta + head + code, meta + code + '<style></style>' + head,
      code + meta + head, meta + code + head + '<script src="/extra.js"></script>', meta + code + code + head]) {
      write(stale)
      assert.throws(() => check(site), /callback.html/)
    }
    write(meta + code + head)
    check(site)
  }
})

test('only the Control entry uses the inlined page adapter, including in development', () => {
  const config = readFileSync(join(root, 'vite.config.ts'), 'utf8')
  assert.ok(config.includes("if (path.resolve(context.filename) !== path.resolve(__dirname, 'index.html')) return html"))
  assert.ok(config.includes("return controlEntry(html)"))
  assert.equal(controlEntry(readFileSync(join(root, 'index.html'), 'utf8')).split('muon3d.theme.js').length, 2)
  check()
})
