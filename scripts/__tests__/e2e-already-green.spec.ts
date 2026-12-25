import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { load } from 'js-yaml'
import { describe, expect, it } from 'vitest'
import { alreadyGreen, SHARDS, SUMMARY } from '../../tools/e2e-already-green.mjs'

const TREE = 'a'.repeat(40)
const OTHER = 'b'.repeat(40)
const REPO = 'owner/repo'

const shards = Array.from({ length: SHARDS }, (_, i) => ({ name: `Playwright shard ${i + 1}/${SHARDS}`, conclusion: 'success' }))
const jobs = [...shards, { name: SUMMARY, conclusion: 'success' }]
const run = {
  id: 7,
  path: '.github/workflows/e2e.yml',
  event: 'pull_request',
  status: 'completed',
  conclusion: 'success',
  head_repository: { full_name: REPO },
  head_sha: 'c'.repeat(40),
  html_url: 'https://example.test/runs/7'
}

/** The API with made-up answers: one record, for TREE. */
const SHA = 'd'.repeat(40)
const pull = { merged_at: '2026-12-25T00:00:00Z', merge_commit_sha: SHA, base: { ref: 'develop' }, head: { sha: run.head_sha } }

function api (over: { run?: object, jobs?: object[], pulls?: object[] } = {}) {
  return async (path: string) => {
    if (path.startsWith(`commits/${SHA}/pulls`)) return over.pulls ?? [pull]
    if (path.startsWith('actions/artifacts')) {
      const name = new URLSearchParams(path.split('?')[1]).get('name')
      return { artifacts: name === `e2e-tree-${TREE}` ? [{ name, workflow_run: { id: 7 } }] : [] }
    }
    if (path.startsWith('actions/runs/7/jobs')) return { jobs: over.jobs ?? jobs }
    return { ...run, ...over.run }
  }
}

const ask = (get = api(), over: object = {}) =>
  alreadyGreen({ event: 'push', ref: 'refs/heads/develop', sha: SHA, tree: TREE, repository: REPO, get, ...over })

describe('E2E after a merge: was this tree already green?', () => {
  it('the same tree, green: skipped, and the line names the run', async () => {
    const answer = await ask()
    expect(answer.skip).toBe(true)
    expect(answer.line).toContain(run.html_url)
  })

  it.each([
    ['the run was red', api({ run: { conclusion: 'failure' } })],
    ['the run was cancelled', api({ run: { conclusion: 'cancelled' } })],
    ['the run is not finished', api({ run: { status: 'in_progress', conclusion: null } })],
    ['a shard is missing', api({ jobs: jobs.filter(j => j.name !== `Playwright shard 4/${SHARDS}`) })],
    ['a shard was skipped', api({ jobs: jobs.map(j => j.name === shards[3].name ? { ...j, conclusion: 'skipped' } : j) })],
    ['the summary job is missing', api({ jobs: shards })],
    ['the run came from a fork', api({ run: { head_repository: { full_name: 'someone/repo' } } })],
    ['the run was for another head than the one merged', api({ run: { head_sha: 'e'.repeat(40) } })],
    ['no pull request was merged by this push', api({ pulls: [] })],
    ['the pull request is not merged', api({ pulls: [{ ...pull, merged_at: null }] })],
    ['the record is from another workflow', api({ run: { path: '.github/workflows/other.yml' } })]
  ])('%s: runs', async (_, get) => {
    expect((await ask(get)).skip).toBe(false)
  })

  it('another tree: runs', async () => {
    expect((await ask(api(), { tree: OTHER })).skip).toBe(false)
  })

  it.each([
    ['a pull request', { event: 'pull_request', ref: 'refs/pull/1/merge' }],
    ['another branch', { ref: 'refs/heads/master' }]
  ])('%s is never skipped, and nothing is asked', async (_, over) => {
    const get = async () => { throw new Error('asked') }
    expect((await ask(get, over)).skip).toBe(false)
  })

  it('an answer that cannot be read is not a yes', async () => {
    await expect(ask(async () => { throw new Error('502') })).rejects.toThrow('502')
  })

  it('the workflow has as many shards as the question asks for, and skips only on the word true', () => {
    const doc = load(readFileSync(join(process.cwd(), '.github/workflows/e2e.yml'), 'utf8')) as any
    expect(doc.jobs.e2e.strategy.matrix.shard).toHaveLength(SHARDS)
    expect(doc.jobs['merge-reports'].name).toBe(SUMMARY)
    expect(doc.jobs.tree.if).toBe("github.event_name == 'push'")
    expect(doc.jobs.e2e.if).toContain("needs.tree.outputs.skip != 'true'")
  })
})
