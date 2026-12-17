import { describe, expect, it } from 'vitest'
import {
  appName,
  isLoopback,
  lastUsedText,
  orderApps,
  whereText,
  type ConnectedApp
} from '@/services/account/connectedApps'

const NOW = Math.floor(Date.now() / 1000)

// The console's example row (console-api contract, 27 Oct).
function app (extra: Partial<ConnectedApp> = {}): ConnectedApp {
  return {
    client_id: 'dcr_1',
    name: 'Claude',
    verified: false,
    known: true,
    redirect_hosts: ['claude.ai'],
    client_uri: 'https://claude.ai',
    logo_uri: 'https://claude.ai/logo.png',
    scopes: ['printers:read', 'account:read'],
    approved_at: NOW - 86400 * 3,
    last_used_at: NOW - 300,
    sessions: 1,
    current: false,
    ...extra
  }
}

const control = (): ConnectedApp => app({ client_id: 'fluidd', name: 'Muon3D Control', verified: true, redirect_hosts: ['control.muon3d.com'], client_uri: null, logo_uri: null, current: true })

describe('connected app words', () => {
  it('knows a loopback redirect from a website', () => {
    expect(isLoopback('127.0.0.1:33418')).toBe(true)
    expect(isLoopback('[::1]:8080')).toBe(true)
    expect(isLoopback('localhost')).toBe(true)
    expect(isLoopback('localhost.example.com')).toBe(false)
    expect(isLoopback('127.0.0.1.example.com')).toBe(false)
  })

  it('says where an app signs in from', () => {
    expect(whereText({ redirect_hosts: ['127.0.0.1:33418'] })).toBe('A program on your computer')
    expect(whereText({ redirect_hosts: ['claude.ai', 'localhost:9000'] })).toBe('claude.ai and a program on your computer')
    expect(whereText({ redirect_hosts: [] })).toBe('Nowhere it named')
  })

  it('names an app that is gone, and one with no live session', () => {
    expect(appName({ name: null })).toBe('An app that no longer exists')
    expect(lastUsedText({ last_used_at: null, sessions: 0 })).toBe('Not signed in now')
    expect(lastUsedText({ last_used_at: NOW, sessions: 2 })).toBe('Used just now · signed in 2 times')
  })

  it('keeps the console order but puts this app first', () => {
    const ids = orderApps([app({ client_id: 'a' }), control(), app({ client_id: 'b' })]).map(a => a.client_id)
    expect(ids).toEqual(['fluidd', 'a', 'b'])
  })
})
