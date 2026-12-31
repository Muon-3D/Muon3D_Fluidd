import { readFileSync, existsSync } from 'node:fs'
import { dirname, join, normalize, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * KAN-15204: the typed-commands mixin is in nearly every panel. Nothing it imports at the top may reach the store or the
 * router: src/router/index.ts installs VueRouter, whose $route can then not be stood in for in a panel's test, and a
 * change of printer there goes unseen (ManualProbeDialog.spec). The way to the System page is loaded at the press instead.
 */
const ROOT = process.cwd()

function resolve (spec: string, from: string): string | null {
  let base: string
  if (spec.startsWith('@/')) base = join(ROOT, 'src', spec.slice(2))
  else if (spec.startsWith('.')) base = normalize(join(dirname(from), spec))
  else return null
  for (const file of [`${base}.ts`, `${base}.js`, base, join(base, 'index.ts'), `${base}.vue`]) {
    if (existsSync(file) && !file.endsWith('/') && /\.(ts|js|vue)$/.test(file)) return file
  }
  return null
}

/** Every file reached by static imports and re-exports, never by `import type` or `import()`. */
function reached (start: string): Set<string> {
  const seen = new Set<string>()
  const queue = [join(ROOT, start)]
  while (queue.length) {
    const file = queue.shift()!
    if (seen.has(file)) continue
    seen.add(file)
    const text = readFileSync(file, 'utf8')
    const specs = [
      ...[...text.matchAll(/^import\s+(type\s+)?[^'"]*?['"]([^'"]+)['"]/gm)].filter(m => !m[1]).map(m => m[2]),
      ...[...text.matchAll(/^export\s+(type\s+)?(?:\*|\{[^}]*\})\s*(?:as\s+\w+\s*)?from\s+['"]([^'"]+)['"]/gm)].filter(m => !m[1]).map(m => m[2])
    ]
    for (const spec of specs) {
      const next = resolve(spec, file)
      if (next && !seen.has(next)) queue.push(next)
    }
  }
  return new Set([...seen].map(file => relative(ROOT, file).split('\\').join('/')))
}

describe('KAN-15204: what the typed-commands mixin imports at the top', () => {
  it('reaches neither the store nor the router', () => {
    const files = reached('src/mixins/typed-commands.ts')
    expect(files.has('src/mixins/state.ts')).toBe(true)
    expect(files.has('src/services/system/restart.ts')).toBe(true)
    expect(files.has('src/store/index.ts')).toBe(false)
    expect(files.has('src/router/index.ts')).toBe(false)
  })

  it('would see it: the way to the System page does reach both', () => {
    const files = reached('src/services/system/lead.ts')
    expect(files.has('src/store/index.ts')).toBe(true)
    expect(files.has('src/router/index.ts')).toBe(true)
  })
})
