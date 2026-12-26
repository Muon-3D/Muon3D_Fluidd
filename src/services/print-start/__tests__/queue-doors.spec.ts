/**
 * @vitest-environment node
 *
 * KAN-13309: a queued job may warm a printer's bed, so every add goes past queue-add.ts. This reads the sources for the
 * ways of adding. A new one, also a second one in a file already here, fails until it asks (or is shown not to need to)
 * and is counted below.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The names on their own, so a path without its slash or a method named apart is seen; `print` put on a form of any name.
const ADDS = /serverJobQueuePostJob|\bpost_job\b|job_queue\/job\b|\b(?:append|set)\(\s*['"`]print['"`]/g

const KNOWN: Record<string, number> = {
  // The call itself, and the one function that uses it (the second use: a reorder on a printer too old to move jobs).
  'api/socketActions.ts': 2,
  'services/print-start/queue-add.ts': 2,
  // The printer's own screen: asks through mayAddToSelectedQueue (the second is the refusal gate's case).
  'components/m1/M1Screen.vue': 2,
  'services/panel-embed/allow.ts': 1,
  // The gate that keeps it from a page still opening or a session that ended.
  'plugins/socketClient.ts': 1,
  // Print on printers: each printer's own plate tick, or queueMayHeat says nothing warms.
  'services/print-many/send.ts': 1,
  // The slicer's hand-over: queueMayHeat, right before the add.
  'services/slicer-bridge/adapter.ts': 1,
  // Upload with a start: no caller asks for it (below).
  'api/httpClientActions.ts': 1,
  // Upload with a start, to an OctoPrint printer: OctoPrint has no queue of ours, so this is a start and no add.
  'services/foreign-printers/adapters/octoprint.ts': 1
}

const sources = (readdirSync('src', { recursive: true }) as string[])
  .map(file => file.replace(/\\/g, '/'))
  .filter(file => /\.(ts|js|vue)$/.test(file) && !/(__tests__|\/vendor\/|\.spec\.ts$)/.test(file))
const code = (file: string) => readFileSync(`src/${file}`, 'utf8')

describe('the ways to add a job (KAN-13309)', () => {
  it.each([
    "form.append('print', 'true')",
    'body.set("print", "true")',
    "post('server/job_queue/job')",
    "const method = 'server.job_queue.' + 'post_job'"
  ])('are seen in %s', sample => {
    expect(sample.match(ADDS)).toHaveLength(1)
  })

  it('are the known ones', () => {
    const found = Object.fromEntries(sources
      .map(file => [file, code(file).match(ADDS)?.length ?? 0] as const)
      .filter(([, count]) => count > 0))
    expect(found).toEqual(KNOWN)
  })

  it('has no upload that asks the printer to print, which queues the file when it cannot start', () => {
    const asking = sources.filter(file => /serverFilesUploadPost\([^)]*'gcodes',\s*true|uploadFiles?\([^)]*,\s*true[,)]/.test(code(file)))
    expect(asking).toEqual([])
  })
})
