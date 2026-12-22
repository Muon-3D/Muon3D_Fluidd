import { describe, expect, it } from 'vitest'
import { addressProblem, bluetoothAction, checkAddress, FIND_CHECKS, findPhase, findStatus, searchRunning } from '../find-state'

describe('the find popup state (KAN-9886)', () => {
  it('has seven checks in the storyboard order', () => {
    expect(FIND_CHECKS.map(c => c.id)).toEqual(['on', 'bluetooth', 'near', 'wifi', 'address', 'locked', 'setup'])
  })

  it('never names muon.local as the address, and never asks for a pairing code', () => {
    const text = FIND_CHECKS.map(c => `${c.title} ${c.fix}`).join(' ')
    expect(text).not.toContain('muon.local')
    expect(text.toLowerCase()).not.toContain('code')
    expect(FIND_CHECKS.find(c => c.id === 'address')!.fix).toContain('IP address')
  })

  it('searching until a first search has finished, then nothing, and found wins', () => {
    expect(findPhase({ searching: false, settled: false, found: 0 })).toBe('searching')
    expect(findPhase({ searching: true, settled: true, found: 0 })).toBe('searching')
    expect(findPhase({ searching: false, settled: true, found: 0 })).toBe('nothing')
    expect(findPhase({ searching: true, settled: false, found: 1 })).toBe('found')
  })

  it('keeps searching while the nearby list is unread, even when no scan runs (hosted https)', () => {
    expect(searchRunning({ scanning: false, cloudChecked: false })).toBe(true)
    expect(searchRunning({ scanning: true, cloudChecked: true })).toBe(true)
    expect(searchRunning({ scanning: false, cloudChecked: true })).toBe(false)
    const running = searchRunning({ scanning: false, cloudChecked: false })
    expect(findPhase({ searching: running, settled: true, found: 0 })).toBe('searching')
  })

  it('says each state plainly', () => {
    expect(findStatus('searching', { network: 'Home' }).detail).toContain('Home')
    expect(findStatus('nothing').title).toBe('Nothing found yet')
    expect(findStatus('found', { found: 1, names: ['Hazel'] }).title).toBe('Found Hazel')
    expect(findStatus('found', { found: 3 }).title).toBe('Found 3 printers')
  })

  it('takes an IPv4 address and refuses names', () => {
    expect(checkAddress(' 192.168.1.42 ')).toEqual({ ok: true, host: '192.168.1.42' })
    expect(checkAddress('http://10.0.0.5/')).toEqual({ ok: true, host: '10.0.0.5' })
    expect(checkAddress('')).toEqual({ ok: false, reason: 'empty' })
    expect(checkAddress('muon.local')).toEqual({ ok: false, reason: 'name' })
    expect(checkAddress('192.168.1')).toEqual({ ok: false, reason: 'invalid' })
    expect(checkAddress('192.168.1.300')).toEqual({ ok: false, reason: 'invalid' })
    expect(addressProblem('name')).not.toContain('muon.local')
  })

  it('Bluetooth searches where it can and points at the app where it cannot', () => {
    expect(bluetoothAction(true)).toEqual({ kind: 'search', label: 'Search over Bluetooth' })
    expect(bluetoothAction(false)).toEqual({ kind: 'app', label: 'Get the Muon3D app' })
  })
})
