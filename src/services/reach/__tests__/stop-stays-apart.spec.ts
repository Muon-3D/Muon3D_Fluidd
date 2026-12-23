/**
 * The emergency stop goes out on every way at once (KAN-12771): no order, no held choice, no consent step, no
 * wait. So nothing of the stop may take its ways from `plan` or `open`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(__dirname, '../../..')
const ORDERED = /(from|import)\s*\(?\s*['"][^'"]*\breach(\/(plan|open))?['"]/

function files (dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'vendor' ? [] : files(path)
    return /\.(ts|vue)$/.test(entry.name) ? [path] : []
  })
}

describe('the emergency stop stays apart from the order of ways', () => {
  it('imports neither plan nor open in any file of the stop', () => {
    const stop = files(SRC).filter(path => /stop/i.test(relative(SRC, path)))
    expect(stop.map(path => relative(SRC, path))).toEqual(expect.arrayContaining([
      'services/control/emergency-stop.ts', 'services/control/stop-ways.ts', 'services/control/card-stop.ts'
    ]))
    expect(stop.filter(path => ORDERED.test(readFileSync(path, 'utf8')))).toEqual([])
  })

  it('would see such an import', () => {
    for (const line of ["import { plan } from '@/services/reach/plan'", "import { open } from '../reach/open'", "await import('@/services/reach')"]) {
      expect(line).toMatch(ORDERED)
    }
    expect("import { known } from '@/services/reach/known'").not.toMatch(ORDERED)
  })
})
