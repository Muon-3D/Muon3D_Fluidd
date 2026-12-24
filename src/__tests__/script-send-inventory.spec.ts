import { readdirSync, readFileSync, statSync } from 'fs'
import { join, resolve } from 'path'
import { describe, expect, it } from 'vitest'
import { gcodeRefusal } from '@/services/panel-embed/allow'

/**
 * A G-code script leaves through `sendScript` (services/print-start/send-script),
 * which holds the stop and start rules (KAN-13311). This goes red when another
 * line of code names the script call or its socket method: send it through
 * `sendScript` (or StateMixin's sendGcode, which does), not around it.
 */
const EXCEPTIONS: Record<string, [lines: number, reason: string]> = {
  'api/socketActions.ts': [2, 'the socket call itself'],
  'services/print-start/send-script.ts': [2, 'the one sender'],
  'components/ui/MachineFaultBar.vue': [1, 'sends the fixed Z_POWER_RESET and nothing else'],
  'services/control/lights-store.ts': [1, 'LED_MODE lines built by Control from numbers and its own effect names'],
  'components/m1/M1Screen.vue': [1, 'the framed screen: its allowlist refuses every stop and start word (checked below)'],
  'services/control/lights.ts': [1, 'describes the request as text, sends nothing'],
  'services/panel-embed/allow.ts': [1, 'the list of methods the screen may ask for, sends nothing'],
  'services/print-start/interrupt.ts': [1, 'reads the method name of a request, sends nothing'],
  'store/socket/actions.ts': [3, 'reads the answers, sends nothing']
}

const SRC = resolve(__dirname, '..')
const NAMES = /printerGcodeScript|['"`]printer\.gcode\.script['"`]|gcode\/script/
const COMMENT = /^\s*(\/\/|\/\*|\*)/

function files (dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path)
    return /\.(ts|vue|js)$/.test(name) ? [path] : []
  })
}

describe('who sends G-code scripts', () => {
  it('is the one sender and the named exceptions, no one else', () => {
    const found: Record<string, number> = {}
    for (const path of files(SRC)) {
      const lines = readFileSync(path, 'utf8').split('\n').filter(line => !COMMENT.test(line) && NAMES.test(line)).length
      if (lines) found[path.slice(SRC.length + 1).replace(/\\/g, '/')] = lines
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(EXCEPTIONS).map(([path, [lines]]) => [path, lines])))
  })

  it.each(['M112', 'M 112', 'M112.5', 'M24', 'N1.5 M24', 'M23 a.gcode', 'SDCARD_PRINT_FILE FILENAME=a.gcode', 'SET_LED LED=a\nM112'])('the framed screen may not send %j', script => {
    expect(gcodeRefusal(script)).not.toBe('')
  })
})
