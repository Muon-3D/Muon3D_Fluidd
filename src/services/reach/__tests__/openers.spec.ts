/**
 * One place orders the ways to a printer (KAN-12771). No opener has moved over to `plan` yet, so this holds the files
 * that open a printer themselves today. A new one fails here. A file that moves over is taken off the list: it only
 * gets shorter.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(__dirname, '../../..')
const OPENS = /\b(activateCloudPrinter|activateLocalPrinter|connectInPlace|connectByAddress)\s*\(/

const OPENERS_TODAY = [
  'App.vue',
  'components/muon-cloud/ApprovalWaitHost.vue',
  'components/muon-cloud/LinkPrinterDialog.vue',
  'mixins/printer-entries.ts',
  'mixins/reconnect.ts',
  'services/muon-ble/pairing.ts',
  'services/muon-cloud/account-fallback.ts',
  'services/muon-cloud/activate.ts',
  'services/muon-cloud/connect-in-place.ts',
  'services/muon-cloud/direct-address.ts',
  'services/printer-pages/index.ts'
]

function files (dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'vendor' ? [] : files(path)
    return /\.(ts|vue)$/.test(entry.name) ? [path] : []
  })
}

describe('files that open a printer themselves', () => {
  it('are only the ones not yet moved to the plan', () => {
    const openers = files(SRC)
      .filter(path => OPENS.test(readFileSync(path, 'utf8')))
      .map(path => relative(SRC, path).replace(/\\/g, '/'))
      .filter(path => !path.startsWith('services/reach/'))
    expect(openers.sort()).toEqual([...OPENERS_TODAY].sort())
  })
})
