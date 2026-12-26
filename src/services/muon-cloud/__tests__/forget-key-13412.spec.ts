import { beforeEach, describe, expect, it } from 'vitest'
import { forgetKey } from '../forget-key'
import { allowPlain, notePlainBy, plainChosen } from '../plain-choice'

// KAN-13412: once the person has said that a printer has a new key, nothing of the old one is carried over.
const OLD = 'e5cae5ca'.repeat(8)
const NEW = '1a2b1a2b'.repeat(8)

describe('what was kept under the old key', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
  })

  it('is deleted, and nothing of another printer', () => {
    const address = 'host 192.168.1.5'
    for (const key of [OLD, NEW, address]) allowPlain(key)
    notePlainBy(address, OLD)
    localStorage.setItem('muonKnownLanAddrs', JSON.stringify({ [OLD]: ['192.168.1.5'], [NEW]: ['172.20.10.4'] }))
    localStorage.setItem(`some.note.${OLD}`, 'x')
    localStorage.setItem('some.list', JSON.stringify([OLD, NEW]))
    localStorage.setItem('some.records', JSON.stringify({ a: { endpointId: OLD }, b: { endpointId: NEW } }))
    localStorage.setItem('last.printer', OLD)
    localStorage.setItem('other', 'as it is')
    localStorage.setItem('muon.newKeys', JSON.stringify([{ from: OLD, to: NEW, same: true }]))
    forgetKey(OLD, [{ name: 'Maple', apiUrl: 'http://192.168.1.5', socketUrl: '', active: false, endpointId: OLD }])
    expect([OLD, NEW, address].map(k => plainChosen(k))).toEqual([false, true, false])
    expect(JSON.parse(localStorage.getItem('muonKnownLanAddrs')!)).toEqual({ [NEW]: ['172.20.10.4'] })
    expect(localStorage.getItem(`some.note.${OLD}`)).toBeNull()
    expect(JSON.parse(localStorage.getItem('some.list')!)).toEqual([NEW])
    expect(JSON.parse(localStorage.getItem('some.records')!)).toEqual({ b: { endpointId: NEW } })
    expect(localStorage.getItem('last.printer')).toBeNull()
    expect(localStorage.getItem('other')).toBe('as it is')
    expect(JSON.parse(localStorage.getItem('muon.newKeys')!)).toHaveLength(1)
  })
})
