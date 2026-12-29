// Run only in the source repository. Pass the web roots that should receive this release.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { transformSync } from 'esbuild'
import { adapter, check, digest, files, fingerprint, installFiles, installDirectory, installDigest, installRelease, react, release, root, usesReact } from './check-muon-header.mjs'

const template = join(root, 'scripts/templates/suite-react.tsx')
const installer = join(root, installDirectory(root))
const targets = process.argv.slice(2)
const verifyOnly = targets[0] === '--check'
if (verifyOnly) targets.shift()
const verifier = 'scripts/check-muon-header.mjs'
if (!verifyOnly && targets.length === 1 && targets[0] === '--pin') {
  const source = readFileSync(join(root, 'scripts/templates/muon3d.theme.js'), 'utf8')
  writeFileSync(join(root, 'public/img/muon/v1/muon3d.theme.js'), transformSync(source, { minify: true, target: 'es2020' }).code)
  // Outlined Krona One. A tab icon cannot rely on the page's fonts or CSS.
  const mark = readFileSync(join(root, 'scripts/templates/wordmark.path'), 'utf8').trim()
  if (!/^[MLlQqvhZ\d. -]+$/.test(mark)) throw Error('Invalid wordmark path')
  for (const [scheme, ground, ink] of [['dark', '#101719', '#80D6D1'], ['light', '#FFFFFF', '#1E7F79']]) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">' +
      `<rect width="1024" height="1024" fill="${ground}"/><path fill="${ink}" fill-rule="evenodd" d="${mark}"/></svg>\n`
    writeFileSync(join(root, 'public/img/muon/v1/' + scheme + '.svg'), svg)
  }
  const path = join(root, verifier)
  const version = digest(root)
  writeFileSync(path, readFileSync(path, 'utf8')
    .replace(`adapter = '${adapter}'`, `adapter = '${fingerprint(template)}'`)
    .replace(`installRelease = '${installRelease}'`, `installRelease = '${installDigest(installer)}'`)
    .replace(`release = '${release}'`, `release = '${version}'`))
  console.log('Pinned', version)
} else {
  check()
  if (!targets.length) throw Error('Pass one or more web roots, or --pin to prepare a new release.')
  for (const dir of targets) {
    if (dir.startsWith('--')) throw Error('Unrecognised option ' + dir)
    const target = resolve(dir)
    if (target === root) throw Error('The source is already up to date.')
    if (existsSync(join(target, 'crates/muon-console/Cargo.toml'))) {
      // The service provides discovery hints to first-party limited sessions.
      // No web assets, client credentials or authorisation rules are shared.
      const source = join(root, 'src/services/suite/staff-products.json')
      const contract = join(target, 'crates/muon-console/contracts/staff-products.json')
      if (verifyOnly) {
        const expected = fingerprint(source)
        if (fingerprint(contract) !== expected || readFileSync(contract + '.sha256', 'utf8').trim() !== expected) {
          throw Error(dir + ' has different product grants')
        }
        console.log('Verified product grants in', dir)
        continue
      }
      mkdirSync(dirname(contract), { recursive: true })
      copyFileSync(source, contract)
      writeFileSync(contract + '.sha256', fingerprint(source) + '\n')
      console.log('Copied product grants to', dir)
      continue
    }
    if (verifyOnly) {
      // Use the source pin, never execute the other site's checker.
      check(target)
      if (fingerprint(join(root, verifier)) !== fingerprint(join(target, verifier))) {
        throw Error(dir + ' has a different header verifier')
      }
      console.log('Verified', dir)
      continue
    }
    readFileSync(join(target, 'index.html'))
    for (const file of [...files, verifier]) {
      const path = join(target, file)
      mkdirSync(dirname(path), { recursive: true })
      copyFileSync(join(root, file), path)
    }
    if (usesReact(target)) copyFileSync(template, join(target, react))
    const installDir = installDirectory(target)
    if (installDir) {
      mkdirSync(join(target, installDir), { recursive: true })
      for (const file of installFiles) copyFileSync(join(installer, file), join(target, installDir, file))
    }
    check(target)
    console.log('Copied to', dir)
  }
}
