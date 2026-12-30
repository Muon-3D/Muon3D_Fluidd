/**
 * After a merge into develop: was exactly this tree already tested, all of it, and green? (.github/workflows/e2e.yml)
 *
 * A green pull request run records the tree it tested as the artifact e2e-tree-<tree>. This looks for that name, then
 * reads the run behind it: it must be a successful E2E pull request run from this repository, with every shard and the
 * summary job successful, and whose head commit is the head of the pull request this push merged: a run says for
 * itself which tree it tested, so that alone is not taken. Then, and only then, `skip=true`. Anything else, and any
 * error, leaves the run as it is.
 *
 * Never asked in a pull request, and no commit message or label is read.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const SHARDS = 11
export const SUMMARY = 'Playwright (desktop + phone)'

/** `get(path)`: the repository's API. Returns { skip, line }. Throws when an answer cannot be read. */
export async function alreadyGreen ({ event, ref, sha, tree, repository, get, shards = SHARDS }) {
  const no = why => ({ skip: false, line: `E2E runs: ${why}.` })
  if (event !== 'push' || ref !== 'refs/heads/develop') return no('this is not a push to develop')
  if (!/^[0-9a-f]{40}$/.test(tree)) return no('the tree is not known')
  const pulls = await get(`commits/${sha}/pulls?per_page=30`)
  const merged = pulls.filter(p => p.merged_at && p.merge_commit_sha === sha && p.base?.ref === 'develop')
  if (merged.length !== 1) return no('this push is not the merge of one pull request')
  const head = merged[0].head.sha
  const name = `e2e-tree-${tree}`
  const { artifacts } = await get(`actions/artifacts?name=${name}&per_page=30`)
  for (const artifact of artifacts) {
    if (artifact.name !== name || !artifact.workflow_run?.id) continue
    const run = await get(`actions/runs/${artifact.workflow_run.id}`)
    if (run.path?.split('@')[0] !== '.github/workflows/e2e.yml' || run.event !== 'pull_request') continue
    // A fork's pull request can upload any name it likes.
    if (run.head_repository?.full_name !== repository) continue
    if (run.head_sha !== head) continue
    if (run.status !== 'completed' || run.conclusion !== 'success') continue
    const { jobs } = await get(`actions/runs/${run.id}/jobs?filter=latest&per_page=100`)
    const green = job => jobs.filter(j => j.name === job).length === 1 && jobs.find(j => j.name === job).conclusion === 'success'
    const needed = [SUMMARY, ...Array.from({ length: shards }, (_, i) => `Playwright shard ${i + 1}/${shards}`)]
    if (!needed.every(green)) continue
    return { skip: true, line: `E2E skipped: tree ${tree} was already green, all ${shards} shards, in ${run.html_url}` }
  }
  return no(`no complete green run for tree ${tree}`)
}

async function main () {
  const { GITHUB_EVENT_NAME, GITHUB_REF, GITHUB_SHA, GITHUB_REPOSITORY, GITHUB_API_URL, GITHUB_TOKEN, GITHUB_OUTPUT } = process.env
  const get = async path => {
    const response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${path}`, {
      headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(30_000)
    })
    if (!response.ok) throw new Error(`${response.status} for ${path}`)
    return response.json()
  }
  let answer
  try {
    const tree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim()
    answer = await alreadyGreen({ event: GITHUB_EVENT_NAME, ref: GITHUB_REF, sha: GITHUB_SHA, tree, repository: GITHUB_REPOSITORY, get })
  } catch (error) {
    answer = { skip: false, line: `E2E runs: the earlier runs could not be read (${error.message}).` }
  }
  console.log(`::notice::${answer.line}`)
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `skip=${answer.skip}\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
