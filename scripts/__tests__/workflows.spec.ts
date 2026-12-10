import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { load } from 'js-yaml'
import { describe, expect, it } from 'vitest'

interface WorkflowDoc {
  on?: {
    pull_request?: {
      paths?: string[]
    }
  }
  jobs?: Record<string, { name?: string }>
}

interface WorkflowStep {
  name?: string
  run?: string
  env?: WorkflowEnv
}

type WorkflowEnv = Record<string, string | number | boolean>

type DeployWorkflowDoc = WorkflowDoc & {
  name?: string
  on?: { push?: { branches?: string[] } }
  concurrency?: { group?: string }
  env?: WorkflowEnv
  jobs?: Record<string, { if?: string, env?: WorkflowEnv, steps?: WorkflowStep[] }>
}

function readWorkflow (file: string) {
  const raw = readFileSync(join(process.cwd(), '.github/workflows', file), 'utf8')
  return load(raw) as DeployWorkflowDoc
}

function echoesSecret (script: string, env: WorkflowEnv = {}) {
  const secretExpression = /\$\{\{\s*secrets\s*(?:\.|\[)/i
  const echoArguments = /(?:^|[;&|])\s*echo\s+([^\r\n]*)/gm
  const shellVariable = /\$(?:\{([_a-zA-Z]\w*)\}|([_a-zA-Z]\w*))/g

  for (const [, args] of script.replace(/\\\r?\n/g, ' ').matchAll(echoArguments)) {
    if (secretExpression.test(args)) return true

    for (const [, bracedName, bareName] of args.matchAll(shellVariable)) {
      if (secretExpression.test(String(env[bracedName ?? bareName] ?? ''))) return true
    }
  }

  return false
}

const REQUIRED_ACCOUNTS_PATHS = [
  'accounts.html',
  'vite.config.accounts.ts',
  'public/accounts/**',
  'public/fonts/**',
  'src/accounts/**',
  'src/scss/**',
  'src/services/account/**',
  'src/services/suite/**',
  'vendor/muon3d-scenes/**',
  'e2e/accounts-host/**',
  'e2e/fakes/accounts.ts',
  'e2e/a11y.ts',
  'package.json',
  'package-lock.json'
]

describe('GitHub workflows', () => {
  it('e2e-flag-on watches the accounts paths', () => {
    const raw = readFileSync(
      join(process.cwd(), '.github/workflows/e2e-flag-on.yml'),
      'utf8'
    )
    const doc = load(raw) as WorkflowDoc
    const paths = doc.on?.pull_request?.paths ?? []

    for (const entry of REQUIRED_ACCOUNTS_PATHS) {
      expect(paths, `missing path in e2e-flag-on.yml: ${entry}`).toContain(entry)
    }
    expect(paths).toContain('.github/workflows/e2e-flag-on.yml')
    expect(paths).toContain('.github/workflows/deploy-accounts.yml')
    expect(paths).toContain('scripts/__tests__/workflows.spec.ts')
    expect(doc.jobs?.['flag-on']?.name).toBe('Playwright flag-on (accounts, year, first paint)')
  })

  it('e2e-flag-on shards accounts 2 ways and keeps the required check as an aggregate', () => {
    const doc = load(readFileSync(join(process.cwd(), '.github/workflows/e2e-flag-on.yml'), 'utf8')) as {
      jobs: Record<string, {
        name?: string
        if?: string
        needs?: string[]
        strategy?: { matrix?: { shard?: number[] } }
        steps?: { name?: string, run?: string, if?: string, with?: { name?: string } }[]
      }>
    }
    const gate = doc.jobs['accounts-evidence'].if
    const shard = doc.jobs['accounts-shard']
    const aggregate = doc.jobs['flag-on']

    expect(aggregate.name).toBe('Playwright flag-on (accounts, year, first paint)')
    expect([...(aggregate.needs ?? [])].sort()).toEqual(['accounts-shard', 'flag-on-other'])
    expect(aggregate.if).toContain('always()')
    expect(aggregate.if).toContain(gate?.replace(/^\$\{\{ |\s*\}\}$/g, ''))
    const failStep = aggregate.steps?.find(step => step.name?.startsWith('Fail if any part'))
    expect(failStep?.if).toContain("needs.accounts-shard.result != 'success'")
    expect(failStep?.if).toContain("needs.flag-on-other.result != 'success'")
    expect(failStep?.run).toContain('exit 1')

    expect(shard.if).toBe(gate)
    expect(doc.jobs['flag-on-other'].if).toBe(gate)
    expect(shard.strategy?.matrix?.shard).toEqual([1, 2])
    const accountsRun = shard.steps?.find(step => step.run?.includes('test:e2e:accounts'))
    expect(accountsRun?.run).toBe('npm run test:e2e:accounts -- --shard=${{ matrix.shard }}/2')
    const names = Object.values(doc.jobs).flatMap(job => job.steps ?? []).flatMap(step => step.with?.name ? [step.with.name] : [])
    expect(new Set(names).size).toBe(names.length)
    expect(JSON.stringify(doc.jobs['flag-on-other'])).not.toContain('test:e2e:accounts')
  })

  it('deploy-accounts is gated by ACCOUNTS_CD_ENABLED and the develop ref', () => {
    const workflow = readWorkflow('deploy-accounts.yml')
    const deploy = workflow.jobs?.deploy

    expect(workflow.name).toBe('Deploy accounts')
    expect(Object.keys(workflow.on ?? {}).sort()).toEqual(['push', 'workflow_dispatch'])
    expect(workflow.on?.push?.branches).toEqual(['develop'])
    expect(Object.keys(workflow.jobs ?? {})).toEqual(['deploy'])
    expect(deploy?.if).toBe("vars.ACCOUNTS_CD_ENABLED == 'true' && github.ref == 'refs/heads/develop'")
    expect(deploy?.steps?.[0]?.run).toBe('test "$GITHUB_REF" = refs/heads/develop')
    expect(workflow.concurrency?.group).toBe('deploy-accounts')
  })

  it('deploy-accounts builds accounts and deploys accounts <sha>', () => {
    const steps = readWorkflow('deploy-accounts.yml').jobs?.deploy?.steps ?? []
    const commands = steps.flatMap(step => (step.run ?? '').split('\n').map(line => line.trim()))

    expect(commands).toContain('npm run build:accounts')
    expect(commands).not.toContain('npm run build')

    const pack = steps.find(step => step.name === 'Mark the release and pack it')?.run ?? ''
    expect(pack).toContain('"${GITHUB_SHA}" > dist-accounts/muon-release.txt')
    expect(pack).toMatch(/find dist-accounts -type l/)
    expect(pack).toContain('tar --exclude=\'./.vite\' -czf "${RUNNER_TEMP}/site.tgz" -C dist-accounts .')

    const deploy = steps.find(step => step.name === 'Deploy over SSH')?.run ?? ''
    expect(deploy).toMatch(/\bssh -T\b/)
    expect(deploy).toContain('"deploy accounts ${GITHUB_SHA}" < "${RUNNER_TEMP}/site.tgz"')

    const verify = steps.find(step => step.name === 'Verify the live release')?.run ?? ''
    expect(verify).toContain('for i in 1 2 3 4 5 6; do')
    expect(verify).toContain('curl -fsS https://accounts.muon3d.com/muon-release.txt')
    expect(verify).toContain('[ "$live" = "${GITHUB_SHA}" ]')
    expect(steps.find(step => step.name === 'Summary')?.run).toContain('rollback accounts')
  })

  describe.each([
    ['deploy-control.yml', 'control', 'dist'],
    ['deploy-accounts.yml', 'accounts', 'dist-accounts']
  ])('%s carries recent hashed assets (KAN-9641)', (file, prefix, dist) => {
    const steps = readWorkflow(file).jobs?.deploy?.steps ?? []
    const index = (name: string) => steps.findIndex(step => step.name === name)
    const script = readFileSync(join(process.cwd(), 'scripts/carry-assets.sh'), 'utf8')

    it('restores the store by run id with a prefix fallback, and saves it after the deploy', () => {
      const restore = steps[index('Restore the asset store')] as WorkflowStep & { uses?: string, with?: Record<string, string> }
      expect(restore.uses).toMatch(/^actions\/cache\/restore@v4$/)
      expect(restore.with?.key).toBe(`${prefix}-assets-\${{ github.run_id }}`)
      expect(restore.with?.['restore-keys']?.trim()).toBe(`${prefix}-assets-`)

      const save = steps[index('Save the asset store')] as WorkflowStep & { uses?: string, with?: Record<string, string> }
      expect(save.uses).toBe('actions/cache/save@v4')
      expect(save.with?.path).toBe(restore.with?.path)
      expect(index('Save the asset store')).toBeGreaterThan(index('Deploy over SSH'))
    })

    it('carries before the release is packed, so the tarball and the symlink check see the old files', () => {
      expect(index('Carry recent hashed assets')).toBeGreaterThan(index('Restore the asset store'))
      expect(index('Carry recent hashed assets')).toBeLessThan(index('Mark the release and pack it'))
      expect(steps[index('Carry recent hashed assets')].run).toContain(`scripts/carry-assets.sh ${dist} `)
      expect(steps[index('Mark the release and pack it')].run).toMatch(new RegExp(`find ${dist} -type l`))
    })

    it('the carry script never overwrites, prunes by deploy count and age, and logs the counts', () => {
      expect(script).toContain('cp -n')
      const plainCopies = script.split(/\r?\n/).filter(line => /^\s*cp\s/.test(line) && !line.includes('cp -n'))
      expect(plainCopies).toEqual(['cp "${work}/manifest.kept" "$manifest"'])
      expect(script).toMatch(/KEEP_DEPLOYS:-3/)
      expect(script).toMatch(/MAX_AGE_SECONDS:-604800/)
      expect(script).toContain('rm -f')
      expect(script).toMatch(/carried \$\{carried\}, new \$\{new_count\}, pruned \$\{pruned\}/)
      expect(script).toContain('find "${store}/files" -type l -delete')
    })
  })

  it('no workflow echoes a secret', () => {
    const files = readdirSync(join(process.cwd(), '.github/workflows')).filter(file => /\.ya?ml$/.test(file))
    let scriptsScanned = 0

    for (const file of files) {
      const workflow = readWorkflow(file)
      for (const job of Object.values(workflow.jobs ?? {})) {
        for (const step of job.steps ?? []) {
          if (!step.run?.trim()) continue

          scriptsScanned++
          const env = { ...workflow.env, ...job.env, ...step.env }
          expect(echoesSecret(step.run, env), `secret echoed in ${file}`).toBe(false)
        }
      }
    }

    expect(scriptsScanned).toBeGreaterThan(0)
  })

  it('detects a direct secret expression in an echo command', () => {
    expect(echoesSecret('echo "${{ secrets.X }}"')).toBe(true)
  })

  it('detects a secret-backed environment variable in an echo command', () => {
    const env = { DEPLOY_SSH_KEY: '${{ secrets.X }}' }

    expect(echoesSecret('echo "$DEPLOY_SSH_KEY"', env)).toBe(true)
    expect(echoesSecret('echo "${DEPLOY_SSH_KEY}"', env)).toBe(true)
  })

  it('build.yml builds both entries', () => {
    const steps = readWorkflow('build.yml').jobs?.build?.steps ?? []
    const control = steps.findIndex(step => step.run?.trim() === 'npm run build')
    const accounts = steps.findIndex(step => step.name === 'Build accounts' && step.run?.trim() === 'npm run build:accounts')

    expect(control).toBeGreaterThanOrEqual(0)
    expect(accounts).toBeGreaterThan(control)
  })

  describe('artifact storage (KAN-9872)', () => {
    interface ArtifactStep {
      name?: string
      if?: string
      uses?: string
      'continue-on-error'?: boolean
      with?: { name?: string, 'retention-days'?: number | string, script?: string }
    }
    interface ArtifactJob { permissions?: Record<string, string>, steps?: ArtifactStep[] }
    interface ArtifactDoc { permissions?: Record<string, string>, jobs: Record<string, ArtifactJob> }

    const readDoc = (file: string) => load(readFileSync(join(process.cwd(), '.github/workflows', file), 'utf8')) as ArtifactDoc
    const uploads = (file: string) => Object.entries(readDoc(file).jobs).flatMap(([job, def]) =>
      (def.steps ?? [])
        .filter(step => step.uses?.startsWith('actions/upload-artifact@'))
        .map(step => ({ job, step, key: `${file}:${job}:${step.name}` }))
    )
    const e2eUploads = [...uploads('e2e.yml'), ...uploads('e2e-flag-on.yml')]
    const isReportOrTrace = (name = '') => /^(blob-report|playwright-)/.test(name)

    // Explicit allowlist: only report and trace uploads that nothing downloads.
    const CONTINUE_ON_ERROR_ALLOWED = [
      'e2e-flag-on.yml:accounts-shard:Upload traces',
      'e2e-flag-on.yml:flag-on-other:Upload traces',
      'e2e.yml:e2e:Upload traces',
      'e2e.yml:merge-reports:Delete blob reports',
      'e2e.yml:merge-reports:Upload HTML report'
    ]

    it('every e2e upload expires after one day', () => {
      expect(e2eUploads.length).toBeGreaterThan(0)
      for (const { key, step } of e2eUploads) {
        expect(step.with?.['retention-days'], key).toBe(1)
      }
    })

    it('playwright reports and traces upload only when the run failed', () => {
      const failureOnly = e2eUploads.filter(({ step }) => /^playwright-/.test(step.with?.name ?? ''))
      expect(failureOnly.map(u => u.key).sort()).toEqual([
        'e2e-flag-on.yml:accounts-shard:Upload traces',
        'e2e-flag-on.yml:flag-on-other:Upload traces',
        'e2e.yml:e2e:Upload traces',
        'e2e.yml:merge-reports:Upload HTML report'
      ])
      for (const { key, step } of failureOnly) {
        expect(step.if, key).toMatch(/failure\(\)|needs\.e2e\.result != 'success'/)
        expect(step.if, key).not.toMatch(/always\(\)/)
      }
    })

    it('continue-on-error appears only on the allowlisted steps', () => {
      const found = Object.entries({ e2e: 'e2e.yml', flag: 'e2e-flag-on.yml' }).flatMap(([, file]) =>
        Object.entries(readDoc(file).jobs).flatMap(([job, def]) =>
          (def.steps ?? []).filter(step => step['continue-on-error'] !== undefined).map(step => `${file}:${job}:${step.name}`)))
      expect(found.sort()).toEqual([...CONTINUE_ON_ERROR_ALLOWED].sort())
    })

    it('no blob-report, build output or evidence upload tolerates failure', () => {
      for (const file of readdirSync(join(process.cwd(), '.github/workflows')).filter(f => f.endsWith('.yml'))) {
        for (const { key, step } of uploads(file)) {
          const name = step.with?.name ?? ''
          if (name.startsWith('blob-report') || name.startsWith('fluidd-') || name.startsWith('accounts-evidence') || name.startsWith('screens-')) {
            expect(step['continue-on-error'], key).toBeUndefined()
          }
        }
      }
    })

    it('merge-reports deletes blob artifacts with a scoped permission, pinned action', () => {
      const doc = readDoc('e2e.yml')
      const job = doc.jobs['merge-reports']
      const steps = job.steps ?? []
      const del = steps.find(step => step.name === 'Delete blob reports')
      expect(doc.permissions).toEqual({ contents: 'read' })
      expect(job.permissions?.actions).toBe('write')
      for (const [name, def] of Object.entries(doc.jobs)) {
        if (name !== 'merge-reports') expect(def.permissions?.actions, name).toBeUndefined()
      }
      // Never delete the blobs when the merge failed or the needed report did not upload: they are then the only evidence.
      expect(steps.find(step => step.name === 'Merge into one HTML report')?.id).toBe('merge')
      expect(steps.find(step => step.name === 'Upload HTML report')?.id).toBe('report')
      expect(del?.if).toBe("${{ always() && steps.merge.outcome == 'success' && steps.report.outcome != 'failure' }}")
      expect(del?.['continue-on-error']).toBe(true)
      expect(del?.uses).toMatch(/^actions\/github-script@[0-9a-f]{40}( |$)/)
      expect(del?.with?.script).toContain('deleteArtifact')
      expect(del?.with?.script).toContain("startsWith('blob-report')")
      expect(steps.indexOf(del as ArtifactStep)).toBeGreaterThan(steps.findIndex(step => step.name === 'Merge into one HTML report'))
    })
  })
})
