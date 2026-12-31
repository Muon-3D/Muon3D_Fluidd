import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * KAN-15328: a restart of Klipper always asks, on the System page. Only these files may call a Klipper restart directly:
 * the System page after its own yes, the services mixin that defines them, and the bounded auto-recovery after a
 * shutdown (KAN-9069). Every other way leads to the System page (leadToSystem).
 */
const ROOT = join(process.cwd(), 'src')

const NAMES = /\b(?:restartKlippy|firmwareRestartKlippy|serviceRestartKlipper)\b/
const MAY_CALL_NAMES = ['src/views/System.vue', 'src/mixins/services.ts']
const SOCKET = /\b(?:printerRestart|printerFirmwareRestart)\b|\bmachineServicesRestart\(\s*['"]klipper['"]|\bserviceRestartByName\(\s*['"]klipper['"]/
const MAY_CALL_SOCKET = ['src/api/socketActions.ts', 'src/mixins/services.ts', 'src/services/recovery/controller.ts']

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
    expect(files.filter(f => NAMES.test(f.text) && !MAY_CALL_NAMES.includes(f.file)).map(f => f.file)).toEqual([])
  })

  it('no other file sends a Klipper restart itself', () => {
    expect(files.filter(f => SOCKET.test(f.text) && !MAY_CALL_SOCKET.includes(f.file)).map(f => f.file)).toEqual([])
  })
})
