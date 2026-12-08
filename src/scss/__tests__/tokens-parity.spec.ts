import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ACCENTS } from '@/services/settings/general'

/**
 * Parity between Control's shipped glass tokens (src/scss) and the vendored
 * design system CSS (vendor/muon3d-design-system), for the 40 core tokens, in
 * dark and in light. Normalisation and var() resolution follow the staff
 * surface plan, E01 SPEC sections 2.5 and 5. Control keeps its SCSS; nothing
 * under src/ imports the vendored files.
 */

// Q-03 default (plan 02-OPEN-QUESTIONS). Control darkens the accent at runtime; this is its result for Teal.
const CONTROL_LIGHT_ACCENT = '#2e8580'

type Theme = 'dark' | 'light'

interface CoreToken {
  name: string
  themed: boolean
}

const CORE_TOKENS: CoreToken[] = [
  // Theme-independent (18)
  ...['--m3d-radius-xs', '--m3d-radius-sm', '--m3d-radius-float', '--m3d-radius-md', '--m3d-radius-lg', '--m3d-radius-pill',
    '--m3d-motion-instant', '--m3d-motion-fast', '--m3d-motion-base', '--m3d-motion-slow', '--m3d-motion-slower',
    '--m3d-motion-camera', '--m3d-motion-stagger',
    '--m3d-ease-standard', '--m3d-ease-enter', '--m3d-ease-exit',
    '--m3d-motion-press-scale', '--m3d-glass-filter'
  ].map(name => ({ name, themed: false })),
  // Per theme (22)
  ...['--m3d-bg', '--m3d-surface', '--m3d-surface-2', '--m3d-inset', '--m3d-raised', '--m3d-fill', '--m3d-fill-2',
    '--m3d-fill-strong', '--m3d-border', '--m3d-border-strong', '--m3d-text', '--m3d-text-muted', '--m3d-text-subtle',
    '--m3d-hover', '--m3d-success', '--m3d-warning', '--m3d-danger', '--m3d-segment', '--m3d-switch-off',
    '--m3d-glass-thick', '--m3d-accent', '--m3d-focus-ring'
  ].map(name => ({ name, themed: true }))
]

// ---------------------------------------------------------------- reading --

const read = (path: string): string => readFileSync(join(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n')

/** Drops /* ... *\/ and // ... comments (not the // of a URL). */
const stripComments = (css: string): string =>
  css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

type Decls = Map<string, string>

/** The declarations of the block whose header matches `header` (exact selector text, found by regex). */
function extractBlock (css: string, header: RegExp, label: string): Decls {
  const m = header.exec(css)
  if (!m) throw new Error(`Control block not found: ${label}`)
  let depth = 1
  const i = m.index + m[0].length
  const tokens = /#\{[^}]*\}|\{|\}/g
  tokens.lastIndex = i
  let end = -1
  for (let t = tokens.exec(css); t; t = tokens.exec(css)) {
    if (t[0] === '{') depth++
    else if (t[0] === '}' && --depth === 0) { end = t.index; break }
  }
  if (end < 0) throw new Error(`Control block not found: ${label}`)
  const decls: Decls = new Map()
  const body = css.slice(i, end)
  for (const d of body.matchAll(/(--m3d-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    if (!decls.has(d[1])) decls.set(d[1], d[2].trim())
  }
  return decls
}

const glassScss = stripComments(read('src/scss/muon3d-glass.scss'))
const baseScss = stripComments(read('src/scss/muon3d.scss'))

const control = {
  base: extractBlock(glassScss, /^#\{\$glass\},\n#\{\$glass\} \.v-application \{/m, '#{$glass},\\n#{$glass} .v-application'),
  dark: extractBlock(glassScss, /^#\{\$glass\},\n#\{\$glass\} \.v-application\.theme--dark \{/m, '#{$glass},\\n#{$glass} .v-application.theme--dark'),
  light: extractBlock(glassScss, /^#\{\$glass\} \.v-application\.theme--light \{/m, '#{$glass} .v-application.theme--light'),
  root: extractBlock(baseScss, /^:root \{/m, ':root {')
}

const vendored = (file: string): string => stripComments(read(`vendor/muon3d-design-system/${file}`))
const glassCss = vendored('glass.css')
const ds = {
  light: extractBlock(glassCss, /^\[data-m3d-style='glass'\] \{/m, "[data-m3d-style='glass'] {"),
  dark: extractBlock(glassCss, /^\[data-m3d-style='glass'\](?:\[data-theme='dark'\]|,?\s*\[data-m3d-style='glass'\]\s*\[data-theme='dark'\])[^{]*\{/m, "[data-m3d-style='glass'][data-theme='dark']"),
  language: extractBlock(vendored('language.css'), /^:root \{/m, 'language.css :root {'),
  tokens: extractBlock(vendored('tokens.css'), /^:root \{/m, 'tokens.css :root {')
}

// ------------------------------------------------------------- resolution --

const MAX_DEPTH = 8

/** Replaces every var(--name[, fallback]) in `value` using `lookup`; throws `unresolved var(--name) (<theme>)`. */
function resolveVars (value: string, lookup: (name: string) => string | undefined, theme: string, depth = 0): string {
  if (depth > MAX_DEPTH) throw new Error(`var() nesting too deep (${theme})`)
  let out = ''
  let i = 0
  for (;;) {
    const at = value.indexOf('var(', i)
    if (at < 0) { out += value.slice(i); break }
    out += value.slice(i, at)
    let level = 1
    let j = at + 4
    while (j < value.length && level > 0) {
      if (value[j] === '(') level++
      else if (value[j] === ')') level--
      j++
    }
    const inner = value.slice(at + 4, j - 1)
    const comma = inner.indexOf(',')
    const name = (comma < 0 ? inner : inner.slice(0, comma)).trim()
    const fallback = comma < 0 ? undefined : inner.slice(comma + 1).trim()
    const found = lookup(name)
    if (found !== undefined) out += resolveVars(found, lookup, theme, depth + 1)
    else if (fallback !== undefined) out += resolveVars(fallback, lookup, theme, depth + 1)
    else throw new Error(`unresolved var(${name}) (${theme})`)
    i = j
  }
  return out
}

function controlLookup (theme: Theme | 'any', themed: boolean): (name: string) => string | undefined {
  return (name) => {
    if (name === '--m3d-accent') return theme === 'dark' ? ACCENTS[0].color : CONTROL_LIGHT_ACCENT
    if (themed && theme !== 'any') return control[theme].get(name) ?? control.base.get(name) ?? control.root.get(name)
    return control.base.get(name) ?? control.root.get(name)
  }
}

function dsLookup (theme: Theme | 'any', themed: boolean): (name: string) => string | undefined {
  return (name) => {
    const block = themed && theme === 'dark' ? ds.dark : ds.light
    return block.get(name) ?? ds.language.get(name) ?? ds.tokens.get(name)
  }
}

// ---------------------------------------------------------- normalisation --

type Norm =
  | { kind: 'color', c: [number, number, number, number] }
  | { kind: 'number', n: number }
  | { kind: 'bezier', n: number[] }
  | { kind: 'text', s: string }

const tidy = (v: string): string => v.replace(/\s+/g, ' ').trim().toLowerCase()

function parseColor (v: string): [number, number, number, number] | null {
  let m = /^#([0-9a-f]{3,8})$/.exec(v)
  if (m) {
    let h = m[1]
    if (h.length === 3 || h.length === 4) h = h.split('').map(c => c + c).join('')
    if (h.length !== 6 && h.length !== 8) return null
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), a]
  }
  m = /^rgba?\(\s*([^)]*)\)$/.exec(v)
  if (m) {
    const parts = m[1].split(/\s*[,/]\s*|\s+/).filter(Boolean)
    if (parts.length < 3 || parts.length > 4) return null
    const ch = parts.slice(0, 3).map(Number)
    if (ch.some(Number.isNaN)) return null
    let a = 1
    if (parts[3] !== undefined) {
      a = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])
      if (Number.isNaN(a)) return null
    }
    return [ch[0], ch[1], ch[2], a]
  }
  m = /^color-mix\(in srgb,\s*(.+?)\s+(\d+(?:\.\d+)?)%,\s*transparent\)$/.exec(v)
  if (m) {
    const base = parseColor(m[1])
    return base ? [base[0], base[1], base[2], base[3] * parseFloat(m[2]) / 100] : null
  }
  return null
}

function normalise (raw: string): Norm {
  const v = tidy(raw)
  const color = parseColor(v)
  if (color) return { kind: 'color', c: color }
  let m = /^(-?\d*\.?\d+)(ms|s)$/.exec(v)
  if (m) return { kind: 'number', n: parseFloat(m[1]) * (m[2] === 's' ? 1000 : 1) }
  m = /^-?\d*\.?\d+$/.exec(v)
  if (m) return { kind: 'number', n: parseFloat(v) }
  m = /^cubic-bezier\(([^)]*)\)$/.exec(v)
  if (m) return { kind: 'bezier', n: m[1].split(',').map(Number) }
  return { kind: 'text', s: v }
}

function same (a: Norm, b: Norm): boolean {
  if (a.kind === 'color' && b.kind === 'color') {
    return a.c[0] === b.c[0] && a.c[1] === b.c[1] && a.c[2] === b.c[2] && Math.abs(a.c[3] - b.c[3]) <= 0.005
  }
  if (a.kind === 'number' && b.kind === 'number') return a.n === b.n
  if (a.kind === 'bezier' && b.kind === 'bezier') return a.n.length === b.n.length && a.n.every((x, i) => x === b.n[i])
  if (a.kind === 'text' && b.kind === 'text') return a.s === b.s
  return false
}

// ------------------------------------------------------------------ tests --

/**
 * Where Control differs from the design system on purpose, with who asked. Each is
 * pinned to its own value, so a change on either side still fails a test.
 * Jack, 7 Dec 2026 (I-857, KAN-9080; stepped down in I-862, KAN-9148): Control's dark greys are #141414, #1A1A1A and #2A2A2A.
 */
const CONTROL_ONLY: Record<string, string> = {
  '--m3d-bg (dark)': '#141414',
  '--m3d-surface (dark)': '#1a1a1a',
  '--m3d-surface-2 (dark)': '#2a2a2a',
  '--m3d-raised (dark)': '#2a2a2a'
}

describe('Control glass tokens match the vendored design system', () => {
  for (const [key, value] of Object.entries(CONTROL_ONLY)) {
    const [name, theme] = [key.split(' ')[0], key.slice(key.indexOf('(') + 1, -1) as Theme]
    it(`${key} is Control's own ${value} (I-857 / I-862)`, () => {
      const raw = controlLookup(theme, true)(name)
      expect(raw && normalise(resolveVars(raw, controlLookup(theme, true), theme))).toEqual(normalise(value))
      // Once the design system takes the same grey, this exception should go.
      const ds = dsLookup(theme, true)(name)
      expect(ds && normalise(resolveVars(ds, dsLookup(theme, true), theme)), `${key}: the design system now matches; drop the exception`).not.toEqual(normalise(value))
    })
  }

  for (const { name, themed } of CORE_TOKENS) {
    const themes: Array<Theme | 'any'> = themed ? ['dark', 'light'] : ['any']
    for (const theme of themes) {
      if (`${name} (${theme})` in CONTROL_ONLY) continue
      it(`${name} (${theme}) equals Control`, () => {
        const controlRaw = controlLookup(theme, themed)(name)
        const dsRawFound = dsLookup(theme, themed)(name)
        if (controlRaw === undefined) throw new Error(`${name} (${theme}): Control (missing)`)
        const controlValue = resolveVars(controlRaw, controlLookup(theme, themed), theme)
        const dsValue = dsRawFound === undefined ? undefined : resolveVars(dsRawFound, dsLookup(theme, themed), theme)
        const equal = dsValue !== undefined && same(normalise(controlValue), normalise(dsValue))
        expect(equal, `${name} (${theme}): Control ${controlRaw} vs design system ${dsRawFound ?? '(missing)'}`).toBe(true)
      })
    }
  }

  it('the vendored tokens are design system v0.7.0 or later', () => {
    const { tag } = JSON.parse(read('vendor/muon3d-design-system/VENDORED.json')) as { tag: string }
    expect(tag).toMatch(/^v(?:0\.(?:7|[89]|\d{2,})\.\d+|[1-9]\d*\.\d+\.\d+)$/)
  })
})
