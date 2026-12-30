import { describe, expect, it } from 'vitest'
import { isManagedConsolePath } from '../managedPath'

describe('managed console route classification', () => {
  it.each(['/', '/fleet', '/link', '/console', '/jobs', '/login', '/welcome', '/wifi'])('keeps the Fluidd shell on %s', (path) => {
    expect(isManagedConsolePath(path)).toBe(false)
  })

  it('shows first-run setup without the Fluidd shell', () => {
    expect(isManagedConsolePath('/setup')).toBe(true)
  })

  it('shows the type-on-your-phone page without the Fluidd shell', () => {
    expect(isManagedConsolePath('/type')).toBe(true)
  })
})

describe('the new-printer start page (KAN-9303)', () => {
  it.each(['/printers/new/367a', '/printers/new/367A', '/printers/new/367a/'])('hides the Fluidd shell on %s', (path) => {
    expect(isManagedConsolePath(path)).toBe(true)
  })

  it.each(['/printers', '/printers/new', '/printers/new/', '/printers/newt', '/printers/new/a/b', '/printers/new/hello-world', '/printers/new/367a/b'])('keeps the shell on %s', (path) => {
    expect(isManagedConsolePath(path)).toBe(false)
  })
})

// The hosted link must reach setup without the ordinary printer shell trying to open a saved printer.
it('KAN-14760: both the setup shortcut and the finding page are independent', () => {
  expect(isManagedConsolePath('/setup/find')).toBe(true)
  expect(isManagedConsolePath('/new')).toBe(true)
})
