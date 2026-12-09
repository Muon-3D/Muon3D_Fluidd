import { describe, expect, it } from 'vitest'
import { isManagedConsolePath } from '../managedPath'

describe('managed console route classification', () => {
  it.each(['/', '/fleet', '/link', '/console', '/jobs', '/login', '/welcome', '/wifi'])('keeps the Fluidd shell on %s', (path) => {
    expect(isManagedConsolePath(path)).toBe(false)
  })

  it('shows first-run setup without the Fluidd shell', () => {
    expect(isManagedConsolePath('/setup')).toBe(true)
  })
})

describe('the new-printer start page (KAN-9303)', () => {
  it.each(['/printers/new/4f2k', '/printers/new/4F2K', '/printers/new/4f2k/'])('hides the Fluidd shell on %s', (path) => {
    expect(isManagedConsolePath(path)).toBe(true)
  })

  it.each(['/printers', '/printers/new', '/printers/new/', '/printers/newt'])('keeps the shell on %s', (path) => {
    expect(isManagedConsolePath(path)).toBe(false)
  })
})
