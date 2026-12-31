import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * KAN-15328: a restart that would stop anything asks, on the System page. Only these files may call a Klipper restart
 * directly: the System page after its own yes, the services mixin that defines them, the config editor at rest, and the
 * bounded auto-recovery after a shutdown (KAN-9069). Every other way leads to the System page (leadToSystem).
 */
const ROOT = join(process.cwd(), 'src')

const NAMES = /\b(?:restartKlippy|firmwareRestartKlippy|serviceRestartKlipper)\b/
const NAME_CALLERS: Record<string, string> = {
  'src/views/System.vue': 'after its own yes',
  'src/mixins/services.ts': 'defines them',
  'src/components/widgets/filesystem/FileSystem.vue': 'the editor\'s Save and restart: at rest the editor\'s OK, or Always, is the yes; otherwise the System page asks (klipperRestartAtRest, ruling KAN-15328)'
}
const SOCKET = /\b(?:printerRestart|printerFirmwareRestart)\b|\bmachineServicesRestart\(\s*['"]klipper['"]|\bserviceRestartByName\(\s*['"]klipper['"]/
const MAY_CALL_SOCKET = ['src/api/socketActions.ts', 'src/mixins/services.ts', 'src/services/recovery/controller.ts']

// A restart given as text to a sender, past the way to the System page. sendTypedGcode is that way, so it is not one.
const TEXT_RESTART = /\b(?:sendGcode|printerGcodeScript|sendScript)\(\s*(?:[^,()]*,\s*)?['"`]\s*(?:FIRMWARE_)?RESTART\b/

// SAVE_CONFIG restarts Klipper too. Its known senders, each with what is asked or checked before it.
const SAVE_CONFIG = /\b(?:sendGcode|printerGcodeScript|sendScript|sendTypedGcode)\(\s*(?:[^,()]*,\s*)?['"`]\s*SAVE_CONFIG\b/
const SAVE_CONFIG_SENDERS: Record<string, string> = {
  'src/components/layout/AppBar.vue': 'the bar\'s Save and restart: refused while busy (saveRestartBlocked), and the list of changes is shown first unless set to Always',
  'src/mixins/maintenance.ts': 'Maintenance\'s Save: refused while printing or paused (saveBlocked), then asked (confirmCommandRestart)',
  'src/components/control/ControlActions.vue': 'the Control panel\'s Save: the typed way (sendTypedGcode), with the Console page\'s refusals and question'
}

/** Every source file under src, tests left out. */
function sources (dir = ROOT): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path)
    return /\.(?:ts|vue)$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name) ? [path] : []
  })
}

const files = sources().map(path => ({ file: relative(process.cwd(), path).split('\\').join('/'), text: readFileSync(path, 'utf8') }))

describe('KAN-15328: who may restart Klipper directly', () => {
  it('the scan reads the files it is about', () => {
    expect(files.find(f => f.file === 'src/views/System.vue')?.text).toMatch(NAMES)
    expect(files.find(f => f.file === 'src/services/recovery/controller.ts')?.text).toMatch(SOCKET)
  })

  it('no other file calls restartKlippy, firmwareRestartKlippy or serviceRestartKlipper', () => {
    expect(files.filter(f => NAMES.test(f.text) && !(f.file in NAME_CALLERS)).map(f => f.file)).toEqual([])
  })

  it('no file gives RESTART or FIRMWARE_RESTART as text to a sender', () => {
    expect(TEXT_RESTART.test("this.sendGcode('FIRMWARE_RESTART')")).toBe(true)
    expect(TEXT_RESTART.test("SocketActions.printerGcodeScript('RESTART', wait)")).toBe(true)
    expect(files.filter(f => TEXT_RESTART.test(f.text)).map(f => f.file)).toEqual([])
  })

  it('SAVE_CONFIG is sent only by its known senders, each with its reason', () => {
    expect(files.filter(f => SAVE_CONFIG.test(f.text)).map(f => f.file).sort()).toEqual(Object.keys(SAVE_CONFIG_SENDERS).sort())
  })

  it('no other file sends a Klipper restart itself', () => {
    expect(files.filter(f => SOCKET.test(f.text) && !MAY_CALL_SOCKET.includes(f.file)).map(f => f.file)).toEqual([])
  })
})
