/**
 * @vitest-environment jsdom
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 */
import { describe, expect, it } from 'vitest'
import { getApiConfig } from '@/init'
import { hostConfig, useFirstVisit } from './init-helpers'
import publicConfig from '../../public/config.json'

// KAN-7615: a saved entry at the hosted page's own origin opened a "control.muon3d.com" row stuck on Connecting.
describe('getApiConfig on control.muon3d.com with a saved entry at its own origin', () => {
  useFirstVisit()

  const own = { name: 'control.muon3d.com', apiUrl: 'https://control.muon3d.com', socketUrl: 'wss://control.muon3d.com/websocket', active: true }
  const other = { name: 'Walnut', apiUrl: 'http://muon-walnut-aaaa.local', socketUrl: 'ws://muon-walnut-aaaa.local/websocket', active: false }

  it('does not start on the page itself, and forgets the entry', async () => {
    localStorage.setItem('appInstances', JSON.stringify([own, other]))
    const result = await getApiConfig(hostConfig(publicConfig.blacklist))
    expect(result).toEqual({ apiUrl: '', socketUrl: '' })
    const saved = JSON.parse(localStorage.getItem('appInstances') ?? '[]')
    expect(saved.map((i: { name: string }) => i.name)).toEqual(['Walnut'])
  })
})
