/**
 * A Playwright reporter for the connections suite: what really ran. One line per test, with how it ended and how many
 * expectations it reached, so that a test that is commented out, or that returns before it checks anything, shows
 * (tools/connections-guard.mjs --ran). Written to the folder CONNECTIONS_REPORT names.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const expectsIn = steps => steps.reduce((n, step) => n + (step.category === 'expect' ? 1 : 0) + expectsIn(step.steps ?? []), 0)

export default class ConnectionsReporter {
  results = new Map()

  onBegin (config) {
    this.root = config.rootDir
  }

  onTestEnd (test, result) {
    this.results.set(test.id, {
      file: `e2e/${relative(this.root, test.location.file).replace(/\\/g, '/')}`,
      title: test.title,
      groups: test.titlePath().slice(0, -1),
      browser: test.parent.project().name,
      status: result.status,
      expected: test.expectedStatus,
      expects: expectsIn(result.steps)
    })
  }

  onEnd () {
    const folder = process.env.CONNECTIONS_REPORT
    mkdirSync(folder, { recursive: true })
    const shard = `${process.pid}-${Date.now()}`
    writeFileSync(join(folder, `ran-${shard}.json`), JSON.stringify([...this.results.values()]))
  }

  printsToStdio () {
    return false
  }
}
