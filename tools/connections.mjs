/**
 * npm run test:connections: the guard, the unit tests of connecting, then the browser tests (CONNECTIONS.md).
 *
 *   npm run test:connections                              everything, in every browser of e2e/connections/suite.json
 *   npm run test:connections -- --project=chromium        one browser; other arguments go to Playwright too
 *   npm run test:connections -- --unit | --browsers       one half only
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const args = process.argv.slice(2)
const only = ['--unit', '--browsers'].find(flag => args.includes(flag))
const rest = args.filter(a => a !== '--unit' && a !== '--browsers')
const suite = JSON.parse(readFileSync('e2e/connections/suite.json', 'utf8'))

const run = (command, commandArgs) => {
  const { status } = spawnSync(command, commandArgs, { stdio: 'inherit', shell: process.platform === 'win32' })
  if (status !== 0) process.exit(status ?? 1)
}

if (only !== '--browsers') {
  run('node', ['tools/connections-guard.mjs'])
  run('npx', ['vitest', '--environment', 'jsdom', '--run', ...suite.unit])
}
if (only !== '--unit') run('npx', ['playwright', 'test', '-c', 'e2e/playwright.connections.config.ts', ...rest])
