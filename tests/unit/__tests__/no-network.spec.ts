import { describe, expect, it, vi } from 'vitest'
import { failIfAsked, takeAsked } from '../no-network'

describe('KAN-13965: a unit test never reaches the network', () => {
  it('a fetch fails at once, and is noted even when the code swallows the failure', async () => {
    await expect(fetch('https://service.invalid/a')).rejects.toThrow('unit tests never use the network')
    await window.fetch('https://service.invalid/b').catch(() => {})
    expect(() => failIfAsked()).toThrow('fetch https://service.invalid/b')
  })

  it('a WebSocket cannot be made', () => {
    expect(() => new WebSocket('wss://printer.invalid/websocket')).toThrow('unit tests never use the network')
    expect(takeAsked()).toEqual(['WebSocket wss://printer.invalid/websocket'])
  })

  it('an XMLHttpRequest cannot be sent', () => {
    const xhr = new XMLHttpRequest()
    xhr.open('GET', 'http://printer.invalid/server/info')
    expect(() => xhr.send()).toThrow('unit tests never use the network')
    expect(takeAsked()).toEqual(['XMLHttpRequest http://printer.invalid/server/info'])
  })

  it('what a test replaces itself is its own, and the block is back afterwards', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('ok')))
    await expect(fetch('https://service.invalid/c').then(r => r.text())).resolves.toBe('ok')
    vi.unstubAllGlobals()
    await expect(fetch('https://service.invalid/c')).rejects.toThrow('unit tests never use the network')
    takeAsked()
  })
})
