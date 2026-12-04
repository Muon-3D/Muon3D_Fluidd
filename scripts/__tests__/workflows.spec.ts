import { readFileSync } from 'node:fs'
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
    expect(doc.jobs?.['flag-on']?.name).toBe('Playwright flag-on (accounts, year, first paint)')
  })
})
