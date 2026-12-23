import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative } from 'path'
import { describe, expect, it } from 'vitest'

// KAN-13018: a print start moves the printer. Every place that can send one is listed here and goes through the one
// rule (services/setup-anim/print-block). A new place fails this test until it does.
const SENDS = /printer\.print\.start|\/printer\/print\/start|printerPrintStart|serverJobQueueStart|server\.job_queue\.start|SDCARD_PRINT_FILE|PRINT_START/

/** Sends a start, and asks the rule first. */
const GUARDED = [
  'components/layout/CommandBar.vue',
  'components/widgets/job-queue/JobQueueCard.vue',
  'components/widgets/spoolman/SpoolSelectionDialog.vue',
  'mixins/files.ts',
  'mixins/overview.ts',
  'services/library/print-on.ts',
  'services/print-many/send.ts',
  'services/slicer-bridge/adapter.ts',
  'views/Jobs.vue',
  'views/PrintHandoff.vue'
]

/** Names one without starting anything of its own, and why. */
const OTHERWISE: Record<string, string> = {
  'api/socketActions.ts': 'the call itself; its callers are listed above',
  'components/m1/M1Screen.vue': 'passes on what the printer\'s own screen sends; that screen has its own checks',
  'services/panel-embed/allow.ts': 'the list of what that screen may send',
  'services/foreign-printers/adapters/moonraker.ts': 'other makes of printer, which have no parts to report',
  'mixins/macros.ts': 'keeps PRINT_START out of the macros offered'
}

const root = join(__dirname, '..')
const files = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const path = join(dir, name)
  if (statSync(path).isDirectory()) return ['__tests__', 'vendor', 'monaco', 'locales'].includes(name) ? [] : files(path)
  return /\.(ts|vue|js)$/.test(name) && !/\.spec\./.test(name) ? [path] : []
})
const sending = files(root)
  .map(path => ({ file: relative(root, path).replace(/\\/g, '/'), text: readFileSync(path, 'utf8') }))
  .filter(f => SENDS.test(f.text))

describe('every way a print is started (KAN-13018)', () => {
  it('is known', () => {
    expect(sending.map(f => f.file).filter(f => !GUARDED.includes(f) && !(f in OTHERWISE))).toEqual([])
  })

  it('asks the one rule first', () => {
    const unasked = sending.filter(f => GUARDED.includes(f.file) && !/holdPrintStart|holdQueueStart|printBlock/.test(f.text))
    expect(unasked.map(f => f.file)).toEqual([])
  })
})
