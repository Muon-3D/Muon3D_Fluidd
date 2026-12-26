/**
 * The emergency stop goes out on every way at once (KAN-12771): no order, no held choice, no consent step, no
 * wait. So nothing of the stop may take its ways from `plan` or `open`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(__dirname, '../../..')
const ORDERED = /(from|import)\s*\(?\s*['"][^'"]*\breach(\/(plan|open|index))?(\.ts)?['"]/
const IMPORTS = /(?:from|import)\s*\(?\s*['"]((?:@\/|\.)[^'"]*)['"]/g
/** The stop's own folders and files: what it reaches through these is part of it. */
const OF_THE_STOP = /^services\/control\/|stop/i

function files (dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'vendor' ? [] : files(path)
    return /\.(ts|vue)$/.test(entry.name) ? [path] : []
  })
}

const name = (path: string) => relative(SRC, path).replace(/\\/g, '/')

/** The file an import names, among `all`, or undefined. */
function imported (from: string, spec: string, all: string[]): string | undefined {
  const base = spec.startsWith('@/') ? join(SRC, spec.slice(2)) : resolve(dirname(from), spec)
  return [base, `${base}.ts`, `${base}.vue`, join(base, 'index.ts')].find(path => all.includes(path))
}

describe('the stop path stays independent', () => {
  it('imports neither plan nor open in a file of the stop, nor through its own modules', () => {
    const all = files(SRC)
    const stop = new Set(all.filter(path => /stop/i.test(name(path))))
    expect([...stop].map(name)).toEqual(expect.arrayContaining([
      'services/control/emergency-stop.ts', 'services/control/stop-ways.ts', 'services/control/card-stop.ts'
    ]))
    // A set grows while it is walked: each module of the stop's own is followed in turn.
    for (const path of stop) {
      for (const match of readFileSync(path, 'utf8').matchAll(IMPORTS)) {
        const next = imported(path, match[1], all)
        if (next && OF_THE_STOP.test(name(next))) stop.add(next)
      }
    }
    expect([...stop].filter(path => ORDERED.test(readFileSync(path, 'utf8'))).map(name)).toEqual([])
  })

  it('is not handed on by another module, which the stop could then import', () => {
    const passing = files(SRC)
      .filter(path => !name(path).startsWith('services/reach/'))
      .filter(path => /export[^;\n]*from\s*['"][^'"]*\breach(\/(plan|open|index))?['"]/.test(readFileSync(path, 'utf8')))
    expect(passing.map(name)).toEqual([])
  })

  it('would see such an import', () => {
    for (const line of ["import { plan } from '@/services/reach/plan'", "import { open } from '../reach/open'", "await import('@/services/reach')", "export * from '@/services/reach/index'"]) {
      expect(line).toMatch(ORDERED)
    }
    expect("import { known } from '@/services/reach/known'").not.toMatch(ORDERED)
  })
})
