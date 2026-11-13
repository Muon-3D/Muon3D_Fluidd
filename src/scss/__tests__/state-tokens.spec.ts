import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const scss = readFileSync(`${process.cwd()}/src/scss/muon3d.scss`, 'utf8')
const glass = readFileSync(`${process.cwd()}/src/scss/muon3d-glass.scss`, 'utf8')

// The design system's names and aliases (v0.6.2), the one source for a printer's state colour.
const STATES: Record<string, string> = {
  printing: 'var(--m3d-accent)',
  ready: 'var(--m3d-success)',
  heating: 'var(--m3d-warning)',
  paused: 'var(--m3d-warning)',
  fault: 'var(--m3d-danger)',
  asleep: 'var(--m3d-text-subtle)',
  new: 'var(--m3d-text-muted)'
}
const declarations = (name: string) =>
  [...scss.matchAll(new RegExp(`--m3d-${name}:[ ]*([^;]+);`, 'g'))].map(m => m[1].trim())

describe('state colour tokens', () => {
  it.each(Object.entries(STATES))('--m3d-state-%s is %s, on :root and again on .v-application', (state, alias) => {
    // Twice: var() resolves where it is declared, and the light theme sets
    // success, warning and the text greys on .v-application, not :root.
    expect(declarations(`state-${state}`)).toEqual([alias, alias])
  })

  it('has exactly the seven names', () => {
    const names = new Set([...scss.matchAll(/--m3d-state-([a-z]+):/g)].map(m => m[1]))
    expect([...names].sort()).toEqual(Object.keys(STATES).sort())
  })

  it('defines the focus ring and ring track outside the glass style too', () => {
    expect(declarations('focus-ring')).toEqual(['color-mix(in srgb, var(--m3d-accent) 55%, transparent)'])
    expect(declarations('ring-track')).toEqual(['color-mix(in srgb, var(--m3d-accent) 20%, transparent)'])
  })

  it('has --m3d-accent-text: the accent in dark, #19706b in light unless a custom colour sets its own', () => {
    expect(declarations('accent-text')).toEqual(['var(--m3d-accent)', 'var(--m3d-accent-text-light, #19706b)'])
  })

  it('has light glass accent-soft at 13 % and dark at 16 %', () => {
    const soft = [...glass.matchAll(/--m3d-accent-soft:\s*color-mix\(in srgb, var\(--m3d-accent\) (\d+)%/g)].map(m => m[1])
    expect(soft).toEqual(['16', '13'])
  })
})
