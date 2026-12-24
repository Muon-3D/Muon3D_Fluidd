import { readdirSync, readFileSync, statSync } from 'fs'
import { join, resolve } from 'path'
import { describe, expect, it } from 'vitest'
import { gcodeRefusal } from '@/services/panel-embed/allow'

/**
 * A G-code script leaves through `sendScript` (services/print-start/send-script),
 * which holds the stop and start rules (KAN-13311). This goes red when a line of
 * code names the script call or its socket method, emits on the socket with a
 * method that is not written out, or reaches SocketActions by a computed name:
 * send it through `sendScript` (or StateMixin's sendGcode, which does). The
 * excepted lines are kept word for word, so changing one is looked at again.
 */
const EXCEPTIONS: Record<string, { reason: string, lines: string[] }> = {
  'api/httpClientActions.ts': {
    reason: 'HTTP-shaped calls over the socket: its callers name the method, none a script',
    lines: [
      'const result = await Vue.$socket?.emit(method, { params, onError: error => { refused = error } })'
    ]
  },
  'api/socketActions.ts': {
    reason: 'the socket calls themselves',
    lines: [
      'return Vue.$socket.emit(method, options)',
      'async printerGcodeScript (gcode: string, wait?: string, handMove = false) {',
      '\'printer.gcode.script\', {'
    ]
  },
  'components/m1/M1Screen.vue': {
    reason: 'the framed screen: an M112 or a look-alike becomes the real stop and its allowlist refuses every start word (checked below and in M1Screen-rpc)',
    lines: [
      'const script = method === \'printer.gcode.script\' ? String(params?.script ?? \'\') : \'\'',
      'const send = () => this.$socket.emit(method, { params, onError: error => { if (error.code === 409) sentence = error.message ?? \'\' } })',
      'case \'printer.gcode.script\':'
    ]
  },
  'components/ui/MachineFaultBar.vue': {
    reason: 'sends the fixed Z_POWER_RESET and nothing else',
    lines: [
      'const answer = await this.$socket.emit(\'printer.gcode.script\', {'
    ]
  },
  'services/control/lights-store.ts': {
    reason: 'LED_MODE lines built by Control from numbers and its own effect names',
    lines: [
      'const answer = await SocketActions.printerGcodeScript(script)'
    ]
  },
  'services/control/lights.ts': {
    reason: 'describes the request as text, sends nothing',
    lines: [
      // eslint-disable-next-line no-template-curly-in-string -- a line of source as it is written, not a template
      'return `POST ${base}/printer/gcode/script'
    ]
  },
  'services/panel-embed/allow.ts': {
    reason: 'the list of methods the screen may ask for, sends nothing',
    lines: [
      '\'printer.gcode.script\','
    ]
  },
  'services/print-start/interrupt.ts': {
    reason: 'reads the method name of a request, sends nothing',
    lines: [
      'const script = method === \'printer.gcode.script\' ? (params as { script?: unknown } | undefined)?.script : undefined'
    ]
  },
  'services/print-start/send-script.ts': {
    reason: 'the one sender',
    lines: [
      'export function sendScript (how: ScriptHow, ...args: Parameters<typeof SocketActions.printerGcodeScript>): ScriptSent {',
      'answer = SocketActions.printerGcodeScript(...args)'
    ]
  },
  'store/socket/actions.ts': {
    reason: 'reads the answers, sends nothing',
    lines: [
      'if (method === \'printer.gcode.script\' && String(payload.__request__?.params?.script ?? \'\').startsWith(\'LED_MODE\')) return',
      'if (method === \'printer.gcode.script\' && (String(payload.__request__?.params?.script ?? \'\').includes(\'VARIABLE=muon_material_colour\') || String(payload.__request__?.params?.script ?? \'\').startsWith(\'MUON_SET_FILAMENT\'))) {',
      'if (method === \'printer.gcode.script\' && payload.code >= 400 && payload.code < 500 && payload.__request__?.handMove === true) {'
    ]
  }
}

const PATTERNS = [
  /printerGcodeScript|['"`]printer\.gcode\.script['"`]|gcode\/script/g,
  /\$socket\??\.emit\b(?!\??\.?\(\s*['"])/g,
  /\$socket\??\.?\[/g,
  /SocketActions\s*(\?\.)?\[/g,
  /=\s*SocketActions\b(?!\s*\.)/g
]
const COMMENT = /^\s*(\/\/|\/\*|\*)/
const SRC = resolve(__dirname, '..')

/** The lines of code, trimmed, that the rules above look at. */
function flagged (source: string): string[] {
  const lines = source.split('\n')
  const code = lines.map(line => COMMENT.test(line) ? '' : line).join('\n')
  const hits = new Set<number>()
  for (const pattern of PATTERNS) {
    for (const match of code.matchAll(pattern)) hits.add(code.slice(0, match.index).split('\n').length - 1)
  }
  return [...hits].sort((a, b) => a - b).map(i => lines[i].trim())
}

function files (dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path)
    return /\.(ts|vue|js)$/.test(name) ? [path] : []
  })
}

describe('who sends G-code scripts', () => {
  it('is the one sender and the excepted lines, no one else', () => {
    const found: Record<string, string[]> = {}
    for (const path of files(SRC)) {
      const lines = flagged(readFileSync(path, 'utf8'))
      if (lines.length) found[path.slice(SRC.length + 1).replace(/\\/g, '/')] = lines
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(EXCEPTIONS).map(([path, { lines }]) => [path, lines])))
  })

  it.each([
    'SocketActions.printerGcodeScript(line)',
    'this.$socket.emit(\'printer.gcode.script\', { params })',
    'this.$socket.emit(method, { params })',
    'Vue.$socket?.emit(\n  name, { params })',
    'const emit = this.$socket.emit',
    'this.$socket[\'emit\'](\'x\')',
    // eslint-disable-next-line no-template-curly-in-string -- a line of source as it is written, not a template
    'this.$socket.emit(`printer.${verb}`)',
    'SocketActions[\'printer\' + \'GcodeScript\'](line)',
    'SocketActions?.[name](line)',
    'const actions = SocketActions'
  ])('sees %j planted in a file', planted => {
    expect(flagged(`const a = 1\n${planted}\nconst b = 2`)).toHaveLength(1)
  })

  it('sees an excepted line that was changed', () => {
    const [line] = EXCEPTIONS['components/ui/MachineFaultBar.vue'].lines
    expect(flagged(line)).toEqual([line])
    expect(flagged(line.replace('\'printer.gcode.script\'', 'method'))).not.toEqual([line])
  })

  it('takes a written-out socket method for what it is', () => {
    expect(flagged('this.$socket.emit(\'server.info\', {})\nSocketActions.printerQueryEndstops()')).toEqual([])
  })

  it.each(['M24', 'N1.5 M24', 'M23 a.gcode', 'SDCARD_PRINT_FILE FILENAME=a.gcode', 'SET_LED LED=a\nM24'])('the framed screen may not send %j', script => {
    expect(gcodeRefusal(script)).not.toBe('')
  })
})
