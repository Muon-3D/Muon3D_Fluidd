import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { load } from 'js-yaml'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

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
    expect(paths).toContain('.github/workflows/deploy-upload.yml')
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
    const target = workflow.jobs?.target

    expect(workflow.name).toBe('Deploy accounts')
    expect(Object.keys(workflow.on ?? {}).sort()).toEqual(['push', 'workflow_dispatch'])
    expect(workflow.on?.push?.branches).toEqual(['develop'])
    expect(Object.keys(workflow.jobs ?? {})).toEqual(['target', 'unit', 'build', 'deploy', 'deploy_2', 'deploy_3', 'confirm'])
    expect(target?.if).toBe("vars.ACCOUNTS_CD_ENABLED == 'true' && github.ref == 'refs/heads/develop'")
    expect(target?.steps?.[0]?.run).toBe('test "$GITHUB_REF" = refs/heads/develop')
    expect(workflow.concurrency?.group).toBe('deploy-accounts')
  })

  it('deploy-accounts builds accounts and deploys accounts <sha>', () => {
    const steps = readWorkflow('deploy-accounts.yml').jobs?.build?.steps ?? []
    const commands = steps.flatMap(step => (step.run ?? '').split('\n').map(line => line.trim()))

    expect(commands).toContain('GITHUB_SHA="$COMMIT" npm run build:accounts')
    expect(commands).not.toContain('npm run build')

    const pack = steps.find(step => step.name === 'Mark the release and pack it')?.run ?? ''
    expect(pack).toContain('"${COMMIT}" > dist-accounts/muon-release.txt')
    expect(pack).toMatch(/find dist-accounts -type l/)
    expect(pack).toContain('tar --exclude=\'./.vite\' -czf "${RUNNER_TEMP}/site.tgz" -C dist-accounts .')
  })

  describe.each([
    ['deploy-control.yml', 'control', 'dist'],
    ['deploy-accounts.yml', 'accounts', 'dist-accounts']
  ])('%s carries recent hashed assets (KAN-9641)', (file, prefix, dist) => {
    const steps = readWorkflow(file).jobs?.build?.steps ?? []
    const uploadSteps = readWorkflow('deploy-upload.yml').jobs?.upload?.steps ?? []
    const index = (name: string) => steps.findIndex(step => step.name === name)
    const script = readFileSync(join(process.cwd(), 'scripts/carry-assets.sh'), 'utf8')

    it('restores the store by run id with a prefix fallback, and saves it after the deploy', () => {
      const restore = steps[index('Restore the asset store')] as WorkflowStep & { uses?: string, with?: Record<string, string> }
      expect(restore.uses).toMatch(/^actions\/cache\/restore@v4$/)
      expect(restore.with?.key).toBe(`${prefix}-assets-\${{ github.run_id }}`)
      expect(restore.with?.['restore-keys']?.trim()).toBe(`${prefix}-assets-`)

      const at = (name: string) => uploadSteps.findIndex(step => step.name === name)
      const save = uploadSteps[at('Save the asset store')] as WorkflowStep & { if?: string, uses?: string, with?: Record<string, string> }
      expect(save.uses).toBe('actions/cache/save@v4')
      expect(save.with?.path).toBe(restore.with?.path)
      expect(save.with?.key).toBe('${{ inputs.site }}-assets-${{ github.run_id }}-${{ github.run_attempt }}')
      expect(save.if).toBe("${{ !cancelled() && steps.deploy.outcome == 'success' }}")
      expect(at('Save the asset store')).toBeGreaterThan(at('Deploy over SSH'))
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

  it('deploy-control packs the files ahead where the commit has the script, and deploys an older one without (KAN-13770)', () => {
    const steps = Object.values(readWorkflow('deploy-control.yml').jobs ?? {}).flatMap(job => job.steps ?? [])
    const script = steps.find(step => step.name === 'Pack the files ahead')!.run!
    const dir = mkdtempSync(join(tmpdir(), 'pack-ahead-'))
    // As the runner calls it.
    const run = () => spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], { cwd: dir, encoding: 'utf8' })
    try {
      mkdirSync(join(dir, 'dist'))
      const older = run()
      expect(older.status).toBe(0)
      expect(older.stdout).toContain('no scripts/precompress.mjs')

      mkdirSync(join(dir, 'scripts'))
      writeFileSync(join(dir, 'scripts/precompress.mjs'), "import { writeFileSync } from 'fs'; writeFileSync(process.argv[2] + '/packed', '')")
      expect(run().status).toBe(0)
      expect(existsSync(join(dir, 'dist/packed'))).toBe(true)

      writeFileSync(join(dir, 'scripts/precompress.mjs'), 'process.exit(3)')
      expect(run().status).toBe(3)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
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
      id?: string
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

    // Explicit allowlist: only report and trace uploads that nothing downloads.
    const CONTINUE_ON_ERROR_ALLOWED = [
      'e2e-flag-on.yml:accounts-shard:Upload traces',
      'e2e-flag-on.yml:flag-on-other:Upload traces',
      'e2e.yml:e2e:Upload traces',
      'e2e.yml:merge-reports:Delete blob reports',
      'e2e.yml:merge-reports:Record the tested tree',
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
        // Reading is allowed (the job "tree" asks about earlier runs); only merge-reports may write.
        if (name !== 'merge-reports') expect(def.permissions?.actions, name).not.toBe('write')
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

  describe('web deploy in separate jobs (KAN-12633)', { timeout: 30_000 }, () => {
    interface Step {
      id?: string
      name?: string
      if?: string
      uses?: string
      run?: string
      env?: Record<string, string>
      with?: Record<string, string | boolean>
    }
    interface Job {
      if?: string
      needs?: string | string[]
      strategy?: { 'fail-fast'?: boolean, matrix?: { shard?: number[] } }
      uses?: string
      'runs-on'?: string
      permissions?: Record<string, string>
      outputs?: Record<string, string>
      with?: Record<string, string | number | boolean>
      secrets?: string | Record<string, string>
      steps?: Step[]
      'timeout-minutes'?: number
    }
    interface Doc {
      on: Record<string, { branches?: string[], inputs?: Record<string, Record<string, unknown>> } | null>
      permissions?: Record<string, string>
      concurrency?: Record<string, string | boolean>
      jobs: Record<string, Job>
    }

    const raw = (file: string) => readFileSync(join(process.cwd(), '.github/workflows', file), 'utf8')
    const doc = (file: string) => load(raw(file)) as Doc
    const upload = doc('deploy-upload.yml').jobs.upload
    const uploadSteps = upload.steps ?? []
    const step = (name: string) => uploadSteps.find(s => s.name === name) as Step
    const position = (name: string) => uploadSteps.findIndex(s => s.name === name)
    const TRIES = ['deploy', 'deploy_2', 'deploy_3']

    describe.each([
      ['deploy-control.yml', 'control', "vars.WEB_CD_ENABLED == 'true' && github.ref == 'refs/heads/develop'", 'npm run build', 'control.muon3d.com'],
      ['deploy-accounts.yml', 'accounts', "vars.ACCOUNTS_CD_ENABLED == 'true' && github.ref == 'refs/heads/develop'", 'GITHUB_SHA="$COMMIT" npm run build:accounts', 'accounts.muon3d.com']
    ])('%s', (file, site, gate, buildCommand, host) => {
      const workflow = doc(file)
      const { target, unit, build } = workflow.jobs
      const steps = build.steps ?? []
      const checkouts = (job: Job) => (job.steps ?? []).filter(s => s.uses?.startsWith('actions/checkout@'))

      it('decides whether to deploy, and checks before building', () => {
        expect(target.steps?.[0].run).toBe('test "$GITHUB_REF" = refs/heads/develop')
        expect(Object.keys(workflow.on).sort()).toEqual(['push', 'workflow_dispatch'])
        expect(workflow.on.push?.branches).toEqual(['develop'])
        expect(workflow.permissions).toEqual({ contents: 'read' })
        expect(workflow.concurrency).toEqual({ group: `deploy-${site}`, 'cancel-in-progress': false })
        expect(target.if).toBe(gate)
        for (const job of [target, unit, build]) {
          expect(job['runs-on']).toBe("${{ vars.LINUX_RUNS_ON || 'ubuntu-latest' }}")
          expect(job.permissions).toBeUndefined()
        }
        const commands = steps.flatMap(s => s.run && !s.run.includes('\n') ? [s.run] : [])
          .filter(command => command.includes('npm '))
        const budget = site === 'control' ? ['npm run check:setup-budget'] : []
        expect(commands).toEqual([
          'npm ci',
          'npm run lint -- --no-fix',
          'npm run type-check',
          'npm run circular-check',
          buildCommand,
          ...budget
        ])
        for (const s of [target, unit, build].flatMap(job => job.steps ?? [])) expect(s.if, s.name).toBeUndefined()
      })

      it('gives the deploy secrets to the upload jobs only, by name', () => {
        expect(JSON.stringify([target, unit, build])).not.toMatch(/secrets|DEPLOY_/)
        expect(Object.keys(workflow.jobs)).toEqual(['target', 'unit', 'build', ...TRIES, 'confirm'])
        for (const id of TRIES) {
          const job = workflow.jobs[id]
          expect(job.uses).toBe('./.github/workflows/deploy-upload.yml')
          expect(job.permissions).toEqual({ contents: 'read' })
          expect(job.secrets).toEqual({
            DEPLOY_SSH_KEY: '${{ secrets.DEPLOY_SSH_KEY }}',
            DEPLOY_KNOWN_HOSTS: '${{ secrets.DEPLOY_KNOWN_HOSTS }}'
          })
        }
      })

      it('hands over the pack and the asset store under a key of this run and attempt', () => {
        const prepare = steps.find(s => s.id === 'handover')?.run ?? ''
        expect(prepare).toContain(`echo "key=handover-${site}-\${GITHUB_RUN_ID}-\${GITHUB_RUN_ATTEMPT}"`)
        // The asset store restore matches by this prefix.
        expect(`handover-${site}-`.startsWith(`${site}-assets-`)).toBe(false)
        expect(build.outputs).toEqual({
          commit: '${{ needs.target.outputs.commit }}',
          rollback: '${{ needs.target.outputs.rollback }}',
          'handover-key': '${{ steps.handover.outputs.key }}',
          sha256: '${{ steps.handover.outputs.sha256 }}'
        })
        const save = steps.find(s => s.name === 'Save the release for the upload jobs')
        const check = steps.find(s => s.name === 'Check the release was saved')
        for (const s of [save, check, step('Fetch the release')]) {
          expect(s?.with?.path).toBe('deploy-handover')
        }
        expect(prepare).toContain('tar -cf deploy-handover/asset-store.tar .asset-store')
        expect(check?.with?.['fail-on-cache-miss']).toBe(true)
        expect(check?.with?.['lookup-only']).toBe(true)
        expect(steps.some(s => s.uses?.startsWith('actions/upload-artifact'))).toBe(false)
      })

      it('gives each try the same release, and only the third is the last', () => {
        const delays = ['5 10 15', '5 10 15', '10 20 30 30 30']
        TRIES.forEach((id, i) => {
          expect(workflow.jobs[id].with).toEqual({
            site,
            host,
            serves: expect.stringContaining(host),
            'handover-key': '${{ needs.build.outputs.handover-key }}',
            sha256: '${{ needs.build.outputs.sha256 }}',
            commit: '${{ needs.build.outputs.commit }}',
            rollback: "${{ needs.build.outputs.rollback == 'true' }}",
            try: i + 1,
            last: i === 2,
            'probe-delays': delays[i]
          })
        })
        // Probes of 10 seconds each plus the waits: about 1, 1 and 3 minutes.
        const worst = delays.map(d => d.split(' ').map(Number))
          .map(d => d.reduce((a, b) => a + b, 0) + 10 * (d.length + 1))
        expect(worst).toEqual([70, 70, 180])
      })

      type Outcome = 'deployed' | 'unreachable' | 'failed' | 'superseded' | 'check failed'
      type Result = 'success' | 'failure' | 'cancelled' | 'skipped'
      interface Need { result: Result, outputs: Record<string, string> }

      const starts = (id: string, needs: Record<string, Need>) => {
        const job = workflow.jobs[id]
        // A job sees only what it names in `needs`.
        const named = Object.fromEntries([job.needs ?? []].flat().map(name => [name, needs[name]]))
        // No `if` means success() of what it needs.
        if (!job.if) return Object.values(named).every(need => need.result === 'success')
        const expression = job.if.replace(/^\$\{\{|\}\}$/g, '').replace('!cancelled()', 'true')
        return Boolean(new Function('needs', `return ${expression}`)(named))
      }

      // The last job's own script, on what the other jobs reported.
      let confirmSummary = ''
      const confirm = (needs: Record<string, Need>) => {
        const env = workflow.jobs.confirm.steps?.[0].env ?? {}
        const value = (text: string) => text.replace(/\$\{\{ needs\.(\w+)\.(?:outputs\.(\w+)|result) \}\}/g,
          (_, job: string, output?: string) => output ? needs[job].outputs[output] ?? '' : needs[job].result)
        const dir = mkdtempSync(join(tmpdir(), 'deploy-confirm-'))
        const summary = join(dir, 'summary')
        const status = spawnSync('bash', ['-e', '-c', workflow.jobs.confirm.steps?.[0].run ?? ''], {
          env: {
            ...process.env,
            GITHUB_STEP_SUMMARY: summary,
            ...Object.fromEntries(Object.entries(env).map(([k, v]) => [k, value(v)]))
          }
        }).status
        confirmSummary = existsSync(summary) ? readFileSync(summary, 'utf8') : ''
        rmSync(dir, { recursive: true, force: true })
        return status === 0
      }

      // `lost` names a try that never starts although it should.
      const chain = (outcomes: Outcome[], lost?: string) => {
        const passed: Need = { result: 'success', outputs: {} }
        const needs: Record<string, Need> = { target: passed, unit: passed, build: passed }
        let started = 0
        let red = false
        TRIES.forEach((id, i) => {
          if (id === lost || !starts(id, needs)) {
            needs[id] = { result: 'skipped', outputs: {} }
            return
          }
          started++
          const outcome = outcomes[i]
          const failed = outcome === 'failed' || outcome === 'check failed' ||
            (outcome === 'unreachable' && workflow.jobs[id].with?.last === true)
          red ||= failed
          needs[id] = {
            result: failed ? 'failure' : 'success',
            outputs: {
              unreachable: String(outcome === 'unreachable'),
              deployed: String(outcome === 'deployed'),
              superseded: outcome === 'superseded' ? 'Nothing was deployed. Why.' : ''
            }
          }
        })
        return { started, green: !red && confirm(needs) }
      }

      it('starts the next try only after "unreachable"', () => {
        expect(chain(['deployed'])).toEqual({ started: 1, green: true })
        expect(chain(['unreachable', 'deployed'])).toEqual({ started: 2, green: true })
        expect(chain(['unreachable', 'unreachable', 'deployed'])).toEqual({ started: 3, green: true })
        expect(chain(['unreachable', 'unreachable', 'unreachable'])).toEqual({ started: 3, green: false })
        expect(chain(['failed'])).toEqual({ started: 1, green: false })
        expect(chain(['unreachable', 'failed'])).toEqual({ started: 2, green: false })
        expect(chain(['unreachable', 'unreachable', 'failed'])).toEqual({ started: 3, green: false })
      })

      it('stops when a newer commit comes first (green) or that check fails (red)', () => {
        expect(chain(['superseded'])).toEqual({ started: 1, green: true })
        expect(chain(['unreachable', 'superseded'])).toEqual({ started: 2, green: true })
        expect(confirmSummary).toBe('### Nothing was deployed\n\nNothing was deployed. Why.\n')
        expect(chain(['check failed'])).toEqual({ started: 1, green: false })
        expect(chain(['unreachable', 'check failed'])).toEqual({ started: 2, green: false })
      })

      it('is never green without a deploy because a later try was lost', () => {
        expect(chain(['unreachable'], 'deploy_2')).toEqual({ started: 1, green: false })
        expect(chain(['unreachable', 'unreachable'], 'deploy_3')).toEqual({ started: 2, green: false })
      })

      it('has a last job with no secrets or permissions, which passes when deploys are switched off', () => {
        const job = workflow.jobs.confirm
        expect(job.needs).toEqual(['target', 'build', ...TRIES])
        expect(job.if).toBe('always()')
        expect(job['runs-on']).toBe('ubuntu-latest')
        expect(job.permissions).toEqual({})
        expect(job.uses).toBeUndefined()
        expect(JSON.stringify(job)).not.toMatch(/secrets|github\.token|DEPLOY_SSH/)
        const skipped: Record<string, Need> = Object.fromEntries(['target', 'build', ...TRIES].map(id => [id, { result: 'skipped', outputs: {} }]))
        expect(confirm(skipped)).toBe(true)
        const passed: Need = { result: 'success', outputs: {} }
        // A commit that could not be chosen skips the build too, and that run is red.
        for (const result of ['failure', 'cancelled'] as const) {
          expect(confirm({ ...skipped, target: { result, outputs: {} } }), result).toBe(false)
        }
        for (const result of ['failure', 'cancelled', 'skipped'] as const) {
          expect(confirm({ ...skipped, target: passed, build: { result, outputs: {} } }), result).toBe(false)
        }
        const twice: Need = { result: 'success', outputs: { deployed: 'true' } }
        expect(confirm({ ...skipped, target: passed, build: twice, deploy: twice, deploy_2: twice })).toBe(true)
        expect(confirm({ ...skipped, target: passed, build: passed })).toBe(false)
      })

      it('chooses the commit once, and every shard and the build check out that one (KAN-14368)', () => {
        expect(Object.entries(workflow.jobs).filter(([, job]) => job.steps?.some(s => s.id === 'target')).map(([id]) => id)).toEqual(['target'])
        expect(checkouts(target)).toEqual([])
        for (const job of [unit, build]) {
          expect(job.needs).toBe('target')
          expect(job.if).toBeUndefined()
          expect(checkouts(job).map(s => s.with)).toEqual([{ 'persist-credentials': false, ref: '${{ needs.target.outputs.commit }}' }])
        }
      })

      it('runs every unit test in three shards, beside the build (KAN-14368)', () => {
        expect(unit.strategy).toEqual({ 'fail-fast': false, matrix: { shard: [1, 2, 3] } })
        const test = (unit.steps ?? []).find(s => s.run?.includes('test:unit'))
        expect(test?.run).toBe('npm run test:unit -- --run --shard="${SHARD}/3"')
        expect(test?.env).toEqual({ SHARD: '${{ matrix.shard }}' })
        expect(steps.some(s => s.run?.includes('test:unit'))).toBe(false)
      })

      it.each(['failure', 'cancelled', 'skipped'] as const)('uploads nothing, in any try, when a shard or the build ends in %s (KAN-14368)', result => {
        const passed: Need = { result: 'success', outputs: {} }
        const unreachable: Need = { result: 'success', outputs: { unreachable: 'true' } }
        const good = { target: passed, unit: passed, build: passed, deploy: unreachable, deploy_2: unreachable }
        for (const id of TRIES) {
          expect(starts(id, good), id).toBe(true)
          // GitHub gives the matrix one result, "success" only when all of its shards succeeded.
          for (const job of ['unit', 'build']) {
            expect(starts(id, { ...good, [job]: { result, outputs: {} } }), `${id} after ${job}`).toBe(false)
          }
        }
      })

      it('pins the time limits, tolerates no failure, and offers a rollback input', () => {
        expect([target, unit, build].map(job => job['timeout-minutes'])).toEqual([5, 30, 15])
        expect(workflow.jobs.confirm['timeout-minutes']).toBe(5)
        expect(raw(file)).not.toContain('continue-on-error')
        expect(raw(file)).toContain('an Ubicloud label')
        const input = workflow.on.workflow_dispatch?.inputs?.older_commit
        expect(input).toMatchObject({ required: false, default: '', type: 'string' })
        expect(input?.description).toContain('Roll back')
        // The input reaches a script only through the environment.
        const scripts = Object.values(workflow.jobs).flatMap(job => job.steps ?? []).map(s => s.run ?? '').join('\n')
        expect(scripts).not.toContain('${{')
      })
    })

    it('uploads only from a GitHub machine, with no token permissions and no checkout', () => {
      const workflow = doc('deploy-upload.yml')
      expect(Object.keys(workflow.on)).toEqual(['workflow_call'])
      expect(Object.keys(workflow.jobs)).toEqual(['upload'])
      expect(upload['runs-on']).toBe('ubuntu-latest')
      expect(upload.permissions).toEqual({ contents: 'read' })
      expect(workflow.permissions).toEqual({})
      expect(upload['timeout-minutes']).toBe(15)
      expect(raw('deploy-upload.yml')).not.toContain('continue-on-error')
      expect(uploadSteps.flatMap(s => s.uses ? [s.uses] : [])).toEqual(['actions/cache/restore@v4', 'actions/cache/save@v4'])
      expect(JSON.stringify(workflow)).not.toMatch(/vars\.|self-hosted|secrets:\s*inherit/)
      const withSecrets = uploadSteps.filter(s => JSON.stringify(s).includes('secrets.'))
      expect(withSecrets.map(s => s.name)).toEqual(['Deploy over SSH'])
    })

    it('uploads with the same command, only when the server answered', () => {
      const deploy = step('Deploy over SSH')
      expect(deploy.if).toBe("steps.order.outputs.proceed == 'true'")
      expect(deploy.run).toContain([
        'ssh -T -i "$key" -o IdentitiesOnly=yes -o BatchMode=yes \\',
        '    -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$kh" \\',
        '    deploy@"$deploy_host" "deploy ${SITE} ${COMMIT}" < "${RUNNER_TEMP}/site.tgz"'
      ].join('\n'))
      expect(deploy.run).toContain([
        'umask 077',
        'key="${RUNNER_TEMP}/deploy_key"; kh="${RUNNER_TEMP}/known_hosts"',
        'trap \'rm -f "$key" "$kh"\' EXIT'
      ].join('\n'))
      expect(deploy.run).toContain('chmod 600 "$key" "$kh"')
      const verify = step('Verify the live release')
      expect(verify.if).toBe("steps.order.outputs.proceed == 'true'")
      expect(verify.run).toContain('for i in 1 2 3 4 5 6; do')
      expect(verify.run).toContain('curl -fsS "https://${HOST}/muon-release.txt"')
      expect(verify.run).toContain('[ "$live" = "${COMMIT}" ]')
      expect(step('Summary').run).toContain('rollback ${SITE}')
      expect(upload.outputs).toEqual({
        unreachable: "${{ steps.probe.outputs.reachable == 'false' }}",
        deployed: "${{ steps.live.outputs.deployed == 'true' }}",
        superseded: '${{ steps.order.outputs.superseded }}'
      })
    })

    it('checks the checksum first, and the order of commits after the probe, right before the key', () => {
      expect(uploadSteps.map(s => s.name)).toEqual([
        'Fetch the release',
        'Verify the release',
        'Probe the server',
        'Check this would not replace a newer commit',
        'Deploy over SSH',
        'Save the asset store',
        'Verify the live release',
        'Summary'
      ])
      for (const name of ['Fetch the release', 'Verify the release', 'Probe the server']) {
        expect(step(name).if, name).toBeUndefined()
      }
      const order = step('Check this would not replace a newer commit')
      expect(order.if).toBe("steps.probe.outputs.reachable == 'true'")
      expect(step('Deploy over SSH').if).toBe("steps.order.outputs.proceed == 'true'")
      // Newer is git ancestry only.
      expect(order.run).not.toMatch(/\bdate\b|run_number|run_id|GITHUB_RUN|committer|timestamp/i)
    })

    it('prints no address of the runner', () => {
      const scripts = uploadSteps.map(s => s.run ?? '').join('\n')
      expect(scripts).not.toMatch(/\b(ifconfig|hostname|ipify|ifconfig\.me|icanhazip|169\.254\.169\.254)\b|\bip\s+(a|addr|route)\b|\bssh\b.*\s-v/)
      const probe = step('Probe the server').run ?? ''
      expect([...probe.matchAll(/jq -r '([^']*)'/g)].map(m => m[1])).toEqual([
        '.v1.cloud_name // empty',
        '.v1.region // empty'
      ])
    })

    describe('the step scripts, against local stubs', () => {
      let dir = ''

      beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'deploy-upload-'))
        mkdirSync(join(dir, 'bin'))
        // `timeout 10s bash -c <connect> bash <host> <port>`: the port is the last argument.
        writeFileSync(join(dir, 'bin/timeout'), '#!/usr/bin/env bash\nport="${@: -1}"\nvar="PORT_${port}"\n[ "${!var}" = open ]\n')
        writeFileSync(join(dir, 'bin/sleep'), '#!/usr/bin/env bash\necho "$1" >> "$SLEEPS"\n')
        // Answers by address: the live marker, a comparison of two commits, or the head of develop.
        writeFileSync(join(dir, 'bin/curl'), [
          '#!/usr/bin/env bash',
          'url="${@: -1}"; echo "$url" >> "$CURLS"',
          'out=""; prev=""; for a in "$@"; do [ "$prev" = -o ] && out="$a"; prev="$a"; done',
          'case "$url" in',
          '  */muon-release.txt) fails="$MARKER_FAILS"; http=200; answer="$MARKER" ;;',
          '  */compare/*...develop*) fails="$HISTORY_FAILS"; http="$HISTORY_HTTP"; answer="$HISTORY" ;;',
          '  */compare/*) fails="$COMPARE_FAILS"; http="$COMPARE_HTTP"; answer="$COMPARE" ;;',
          '  *) fails="$HEAD_FAILS"; http="$HEAD_HTTP"; answer="$HEAD_ANSWER" ;;',
          'esac',
          'if [ -n "$fails" ]; then [ -n "$out" ] && printf 000; exit "$fails"; fi',
          'if [ -n "$out" ]; then printf %s "$answer" > "$out"; printf %s "${http:-200}"; else printf %s "$answer"; fi',
          ''
        ].join('\n'))
        writeFileSync(join(dir, 'bin/zstd'), '#!/usr/bin/env bash\n')
        for (const stub of ['timeout', 'sleep', 'curl', 'zstd']) chmodSync(join(dir, 'bin', stub), 0o755)
      })

      afterEach(() => rmSync(dir, { recursive: true, force: true }))

      const read = (name: string) => existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : ''

      const run = (name: string, env: Record<string, string>, script = step(name).run ?? '') => {
        const result = spawnSync('bash', ['-e', '-c', script], {
          cwd: dir,
          encoding: 'utf8',
          env: {
            ...process.env,
            PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
            GITHUB_OUTPUT: join(dir, 'output'),
            GITHUB_STEP_SUMMARY: join(dir, 'summary'),
            RUNNER_TEMP: dir,
            SLEEPS: join(dir, 'sleeps'),
            CURLS: join(dir, 'curls'),
            MARKER: '',
            MARKER_FAILS: '',
            COMPARE: '',
            COMPARE_FAILS: '',
            HEAD_ANSWER: '',
            HEAD_FAILS: '',
            HEAD_HTTP: '',
            HISTORY: '',
            HISTORY_FAILS: '',
            HISTORY_HTTP: '',
            COMPARE_HTTP: '',
            GITHUB_API_URL: 'https://api.invalid',
            GITHUB_REPOSITORY: 'o/r',
            GH_TOKEN: 'stub',
            ...env
          }
        })
        return {
          status: result.status,
          log: `${result.stdout}${result.stderr}`,
          output: read('output').trim(),
          summary: read('summary'),
          sleeps: read('sleeps').trim().split('\n').filter(Boolean)
        }
      }

      const probe = (env: Record<string, string>, instance?: object, vendor?: string) => {
        if (instance) writeFileSync(join(dir, 'instance.json'), JSON.stringify(instance))
        if (vendor) writeFileSync(join(dir, 'vendor'), `${vendor}\n`)
        return run('Probe the server', {
          PROBE_DELAYS: '5 10 15',
          TRY: '1',
          LAST_TRY: 'false',
          PORT_22: 'closed',
          PORT_443: 'closed',
          CLOUD_INIT_DATA: join(dir, 'instance.json'),
          DMI_VENDOR: join(dir, 'vendor'),
          ...env
        })
      }

      it('reachable: records where the runner is and goes on to upload', () => {
        const result = probe({ PORT_22: 'open' }, { v1: { cloud_name: 'azure', region: 'eastus2' } }, 'Microsoft Corporation')
        expect(result.status, result.log).toBe(0)
        expect(result.output).toBe('reachable=true')
        expect(result.sleeps).toEqual([])
        expect(result.summary).toBe('- Try 1 runner cloud: azure; region: eastus2; hardware vendor: Microsoft Corporation\n')
      })

      it('unreachable: an earlier try ends green, saying so in the log and the summary', () => {
        const result = probe({ PORT_443: 'open' }, { v1: { cloud_name: 'aws', region: 'us-east-1' } }, 'Amazon EC2')
        expect(result.status, result.log).toBe(0)
        expect(result.output).toBe('reachable=false')
        expect(result.sleeps).toEqual(['5', '10', '15'])
        expect(result.log).toContain('attempt 4/4')
        expect(result.log).toContain('Port 443 on 187.6.167.136 answers.')
        expect(result.summary).toContain('cloud: aws; region: us-east-1; hardware vendor: Amazon EC2')
        expect(result.summary).toContain('Try 1 could not reach 187.6.167.136:22; port 443 answers')
      })

      it('unreachable on the last try: fails', () => {
        const result = probe({ TRY: '3', LAST_TRY: 'true' })
        expect(result.status).toBe(1)
        expect(result.output).toBe('reachable=false')
        expect(result.summary).toContain('Try 3 could not reach 187.6.167.136:22; port 443 does not answer')
      })

      it('says when the machine does not tell, and never passes an address through', () => {
        const unknown = 'cloud: not available on this machine; region: not available on this machine; hardware vendor: not available on this machine'
        expect(probe({ PORT_22: 'open' }).summary).toContain(unknown)

        rmSync(join(dir, 'summary'))
        const hostile = probe(
          {},
          { v1: { cloud_name: '203.0.113.7', region: '2001:db8::7', local_hostname: 'ip-203-0-113-8' }, ds: { 'public-ipv4': '203.0.113.9' } },
          '203.0.113.10'
        )
        expect(hostile.summary).toContain(unknown)
        expect(`${hostile.log}${hostile.summary}`).not.toMatch(/203[.-]0[.-]113|2001:db8/)
      })

      const OLD = 'a'.repeat(40)
      const NEW = 'b'.repeat(40)

      const THIRD = 'c'.repeat(40)
      const comparison = (base: string) => JSON.stringify({ merge_base_commit: { sha: base } })
      const order = (env: Record<string, string>) => run('Check this would not replace a newer commit',
        { COMMIT: OLD, HOST: 'site.invalid', ROLLBACK: 'false', ...env })
      const MARKER_URL = 'https://site.invalid/muon-release.txt'
      const compareUrl = (from: string, to: string) => `https://api.invalid/repos/o/r/compare/${from}...${to}?per_page=1`
      const HEAD_URL = 'https://api.invalid/repos/o/r/commits/develop'
      const asked = () => read('curls').trim().split('\n')
      // The live commit is NEW; `onDevelop` answers whether develop has it.
      const onDevelop = { MARKER: NEW, HISTORY: comparison(NEW) }

      it('live is ours: goes on without asking GitHub', () => {
        const result = order({ MARKER: OLD })
        expect(result.status, result.log).toBe(0)
        expect(result.output).toBe('proceed=true')
        expect(asked()).toEqual([MARKER_URL])
      })

      it('ours is a strict ancestor of live: stops green, naming both commits', () => {
        const result = order({ ...onDevelop, COMPARE: comparison(OLD) })
        expect(result.status, result.log).toBe(0)
        const line = `Nothing was deployed. This run has ${OLD}; the live site is already on ${NEW}, which is newer.`
        expect(result.output).toBe(`superseded=${line}`)
        expect(result.log).toContain(line)
        expect(result.summary).toContain(line)
        expect(asked()).toEqual([MARKER_URL, compareUrl(NEW, 'develop'), compareUrl(OLD, NEW)])
      })

      it.each([['an ancestor of ours', NEW], ['on another side of a merge', THIRD]])('live is on develop and %s: goes on', (_, base) => {
        const result = order({ ...onDevelop, COMPARE: comparison(base), HEAD_ANSWER: THIRD })
        expect(result.status, result.log).toBe(0)
        expect(result.output).toBe('proceed=true')
        expect(asked()).not.toContain(HEAD_URL)
      })

      const unreadable: Array<[string, Record<string, string>]> = [
        ['missing', { MARKER_FAILS: '22' }],
        ['unreachable', { MARKER_FAILS: '28' }],
        ['empty', { MARKER: '' }],
        ['malformed', { MARKER: '<html>maintenance</html>' }],
        ['not on develop (a branch or fork build)', { MARKER: NEW, HISTORY: comparison(THIRD) }],
        ['unknown to GitHub (404)', { MARKER: NEW, HISTORY_HTTP: '404' }],
        ['unknown to GitHub (422)', { MARKER: NEW, HISTORY_HTTP: '422' }]
      ]

      describe.each(unreadable)('the live marker is %s', (_, marker) => {
        it('the head of develop still deploys, to repair the site', () => {
          const result = order({ ...marker, HEAD_ANSWER: OLD })
          expect(result.status, result.log).toBe(0)
          expect(result.output).toBe('proceed=true')
          expect(asked().at(-1)).toBe(HEAD_URL)
        })

        it('any other commit stops green, naming both commits', () => {
          const result = order({ ...marker, HEAD_ANSWER: THIRD })
          expect(result.status, result.log).toBe(0)
          expect(result.output).toContain('superseded=Nothing was deployed.')
          for (const part of ['Nothing was deployed.', OLD, THIRD]) {
            expect(result.log).toContain(part)
            expect(result.summary).toContain(part)
          }
        })

        it.each([{ HEAD_FAILS: '7' }, { HEAD_HTTP: '500' }, { HEAD_ANSWER: '{"message":"rate limit"}' }])('and red when the head cannot be asked: %o', env => {
          const result = order({ ...marker, ...env })
          expect(result.status).toBe(1)
          expect(result.output).toBe('')
        })
      })

      const apiFailures: Array<Record<string, string>> = [
        { HISTORY_FAILS: '7' },
        { HISTORY_HTTP: '500' },
        { HISTORY_HTTP: '403' },
        { HISTORY_HTTP: '429' },
        { HISTORY: 'not json' },
        { COMPARE_FAILS: '28' },
        { COMPARE_HTTP: '502' },
        { COMPARE_HTTP: '404' },
        { COMPARE: '{"message":"Not Found"}' }
      ]

      it.each(apiFailures)('API failure %o: red, nothing uploaded, even for the head of develop', env => {
        const result = order({ ...onDevelop, COMPARE: comparison(NEW), HEAD_ANSWER: OLD, ...env })
        expect(result.status).toBe(1)
        expect(result.output).toBe('')
        expect(result.log).toContain('nothing was deployed')
        expect(asked()).not.toContain(HEAD_URL)
      })

      it('rollback: asks nothing, and says so', () => {
        const result = order({ ROLLBACK: 'true', ...onDevelop, COMPARE: comparison(OLD) })
        expect(result.status, result.log).toBe(0)
        expect(result.output).toBe('proceed=true')
        expect(result.summary).toContain(`Rollback chosen: deploying the older commit ${OLD}`)
        expect(read('curls')).toBe('')
      })

      describe.each(['deploy-control.yml', 'deploy-accounts.yml'])('%s chooses the commit', file => {
        const script = doc(file).jobs.target?.steps?.find(s => s.id === 'target')?.run ?? ''
        const choose = (older: string, env: Record<string, string> = {}) =>
          run('', { GITHUB_SHA: NEW, OLDER_COMMIT: older, ...env }, script)
        it('this run\'s commit when older_commit is empty', () => {
          const result = choose('')
          expect(result.status, result.log).toBe(0)
          expect(result.output).toBe(`commit=${NEW}\nrollback=false`)
        })

        it('a valid older_commit that develop contains', () => {
          const result = choose(OLD, { HISTORY: comparison(OLD) })
          expect(result.status, result.log).toBe(0)
          expect(result.output).toBe(`commit=${OLD}\nrollback=true`)
          expect(read('curls')).toBe(`https://api.invalid/repos/o/r/compare/${OLD}...develop?per_page=1\n`)
        })

        it.each(['abc123', 'A'.repeat(40), `${'a'.repeat(40)}\n`, '$(touch pwned)', `${'a'.repeat(40)}; touch pwned`])('refuses the malformed %j without asking', older => {
          const result = choose(older)
          expect(result.status).toBe(1)
          expect(result.output).toBe('')
          expect(read('curls')).toBe('')
          expect(existsSync(join(dir, 'pwned'))).toBe(false)
        })

        it.each([{ HISTORY: comparison(NEW) }, { HISTORY_FAILS: '22' }])('refuses one that is not an ancestor, or unknown: %o', env => {
          const result = choose(OLD, env)
          expect(result.status).toBe(1)
          expect(result.output).toBe('')
        })
      })

      it('reports deployed only once the live check sees the commit', () => {
        const live = (answer: string) => run('Verify the live release', { COMMIT: OLD, HOST: 'site.invalid', MARKER: answer })
        const wrong = live(NEW)
        expect(wrong.status).toBe(1)
        expect(wrong.output).toBe('')
        const right = live(OLD)
        expect(right.status).toBe(0)
        expect(right.output).toBe('deployed=true')
      })

      it.each(['deploy-control.yml', 'deploy-accounts.yml'])('accepts only the site and asset store %s packed', file => {
        const prepare = doc(file).jobs.build.steps?.find(s => s.id === 'handover')?.run ?? ''
        mkdirSync(join(dir, '.asset-store'))
        writeFileSync(join(dir, '.asset-store/manifest.tsv'), 'kept')
        writeFileSync(join(dir, 'site.tgz'), 'site')
        const packed = run('', { GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '1' }, prepare)
        expect(packed.status).toBe(0)
        const sha256 = /sha256=([0-9a-f]{64})/.exec(packed.output)?.[1] ?? ''
        rmSync(join(dir, 'site.tgz'))
        rmSync(join(dir, '.asset-store'), { recursive: true })

        const verify = (digest: string) => run('Verify the release', { SHA256: digest, HANDOVER_KEY: 'k' })
        for (const name of ['site.tgz', 'asset-store.tar']) {
          const path = join(dir, 'deploy-handover', name)
          const original = readFileSync(path)
          writeFileSync(path, 'changed')
          expect(verify(sha256).status, name).toBe(1)
          writeFileSync(path, original)
        }
        expect(verify('').status).toBe(1)
        expect(existsSync(join(dir, 'site.tgz'))).toBe(false)

        expect(verify(sha256).status).toBe(0)
        expect(read('site.tgz')).toBe('site')
        expect(read('.asset-store/manifest.tsv')).toBe('kept')

        const missing = verify(sha256)
        expect(missing.status).toBe(1)
        expect(missing.log).toContain("::error::the release 'k' is not in the cache")
      })
    })
  })
})
