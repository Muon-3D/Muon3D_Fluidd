import { spawnSync } from 'node:child_process'
import { specFilter } from './e2e-selection.mjs'

const { CONFIG, SHARD, SPECS, SUITE } = process.env
const args = ['test', '-c', 'e2e/' + CONFIG, '--shard=' + SHARD]
if (SUITE === 'main') args.push('--reporter=blob,github')
const specs = JSON.parse(SPECS)
if (!Array.isArray(specs)) throw new Error('Expected an array of Playwright specs')
args.push(...specs.map(specFilter))

const result = spawnSync('node_modules/.bin/playwright', args, { stdio: 'inherit' })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
