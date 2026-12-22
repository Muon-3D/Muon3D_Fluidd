/* Run from the repository root:
 *   node tools/audit-unused-i18n.cjs [--write | --check <base-ref>]
 * --check verifies the working tree against the exact deletions from the base.
 */
const { execFileSync } = require('node:child_process')
const { readFileSync, writeFileSync } = require('node:fs')
const { isDeepStrictEqual } = require('node:util')
const yaml = require('js-yaml')

const localeDir = 'src/locales/'
const [mode, base] = process.argv.slice(2)
if ((mode === '--check' && !base) || (mode && !['--check', '--write'].includes(mode))) {
  throw new Error('Expected --write or --check <base-ref>')
}
// Scan text so references in data, test fixtures, and config count as uses.
const keyPattern = /(?<![\w-])app(?:\.[\w-]+)+/g
// Detect template fragments, concatenation, and dotted prefix constants.
const dynamicPattern = /["\x27\x60](app\.(?:[\w-]+\.)*[\w-]*)(?=\$\{|['"\x60]\s*\+)|["\x27\x60](app\.(?:[\w-]+\.)*)(?=['"\x60])/g

function messageEntries (mapping, parent = '') {
  return Object.entries(mapping).flatMap(([name, value]) => {
    const key = parent ? parent + '.' + name : name
    return value && typeof value === 'object'
      ? messageEntries(value, key)
      : [[key, value]]
  })
}

function stripMessages (source, messages, removed) {
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const entries = []
  const parents = []

  for (const [index, line] of lines.entries()) {
    if (/^\s*(?:#|$)/.test(line)) continue
    const indent = line.match(/^ */)[0].length
    const parent = parents.at(-1)
    if (parent && indent > parent.indent && parent.leaf) {
      parent.continuation.push(index)
      continue
    }

    const match = line.match(/^ *(['"]?)([\w -]+)\1:(?=\s|$)/)
    if (!match) throw new Error('Unsupported YAML mapping line ' + (index + 1))
    while (parents.at(-1)?.indent >= indent) parents.pop()
    const key = [...parents.map(entry => entry.name), match[2]].join('.')
    const leaf = messages.has(key)
    const entry = { index, name: match[2], key, indent, leaf, continuation: [] }
    entries.push(entry)
    parents.push(entry)
  }

  const discarded = new Set()
  const populated = new Set()
  for (const entry of entries.reverse()) {
    if (removed.has(entry.key) || (!entry.leaf && !populated.has(entry.key))) {
      discarded.add(entry.index)
      for (const index of entry.continuation) discarded.add(index)
    } else {
      populated.add(entry.key.slice(0, entry.key.lastIndexOf('.')))
    }
  }

  const retained = lines.filter((_, index) => !discarded.has(index))
  const trailingBlankLines = lines.length - lines.findLastIndex(line => /\S/.test(line)) - 1
  while (retained.length - retained.findLastIndex(line => /\S/.test(line)) - 1 > trailingBlankLines) {
    retained.pop()
  }
  return retained.join('')
}

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0').filter(Boolean)
const locales = new Map()
const referenced = new Set()
const dynamic = new Set()

for (const file of files) {
  if (file.startsWith(localeDir) && file.endsWith('.yaml')) {
    const source = mode === '--check'
      ? execFileSync('git', ['show', base + ':' + file], { encoding: 'utf8' })
      : readFileSync(file, 'utf8')
    const entries = messageEntries(yaml.load(source))
    locales.set(file, { source, entries })
    for (const [, value] of entries) {
      if (typeof value !== 'string') continue
      for (const [, key] of value.matchAll(/@(?:\.[\w-]+)?:\(?\s*(app(?:\.[\w-]+)+)/g)) {
        referenced.add(key)
      }
    }
    continue
  }

  if (file === 'tools/audit-unused-i18n.cjs') continue
  const source = readFileSync(file, 'utf8')
  if (source.includes('\0') || source.includes('\uFFFD')) continue
  for (const [key] of source.matchAll(keyPattern)) referenced.add(key)
  for (const [, key] of source.matchAll(/['"`](app\.[\w.-]+ [\w .-]+)['"`]/g)) referenced.add(key)
  for (const [, fragment, prefix] of source.matchAll(dynamicPattern)) {
    const text = fragment ?? prefix
    dynamic.add(text.slice(0, text.lastIndexOf('.') + 1))
  }
}

const dynamicPrefixes = [...dynamic].sort()
const english = locales.get(localeDir + 'en.yaml').entries
function isUsed (key) {
  // Preserve the whole namespace when a source file constructs a key in it.
  if (dynamicPrefixes.some(prefix => key.startsWith(prefix))) return true
  if (referenced.has(key)) return true
  // Vue I18n uses pipes within one message. Also preserve separately named plural forms.
  const singular = key.replace(/[_.-](zero|one|two|few|many|other|plural)$/, '')
  if (referenced.has(singular)) return true
  // Preserve keys for the concurrent account menu, footer, and palette work.
  return /(?:account|footer|palette|user_menu)/i.test(key)
}

const removed = new Set(english.map(([key]) => key).filter(key => !isUsed(key)))
const counts = {}
for (const key of removed) {
  const group = key.split('.').slice(0, 2).join('.')
  counts[group] = (counts[group] ?? 0) + 1
}
const updated = []
const missing = {}
for (const [file, { source, entries }] of locales) {
  const expected = entries.filter(([key]) => !removed.has(key))
  const output = expected.length === entries.length ? source : stripMessages(source, new Map(entries), removed)
  const actual = messageEntries(yaml.load(output))
  if (mode === '--check' && output !== readFileSync(file, 'utf8')) {
    throw new Error(file + ' does not match the audit deletions from ' + base)
  }
  if (!isDeepStrictEqual(actual, expected)) {
    const before = new Map(expected)
    const after = new Map(actual)
    const differences = [...new Set([...before.keys(), ...after.keys()])].filter(key => before.get(key) !== after.get(key) || before.has(key) !== after.has(key))
    throw new Error('Unexpected YAML changes in ' + file + ': ' + differences.join(', '))
  }
  updated.push([file, output])
  const absent = removed.size - (entries.length - expected.length)
  if (absent) missing[file] = absent
}
if (mode === '--write') {
  for (const [file, output] of updated) {
    if (output !== locales.get(file).source) writeFileSync(file, output)
  }
}
console.log(JSON.stringify({
  scannedLocales: locales.size,
  total: removed.size,
  counts,
  dynamicPrefixes,
  alreadyAbsent: missing,
  keys: [...removed]
}, null, 2))
