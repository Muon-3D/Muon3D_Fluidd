import { describe, expect, it } from 'vitest'
import { classifyPanelResponse } from '../served'

describe('classifyPanelResponse', () => {
  it('reports a panel when the printer responds with HTML', () => {
    expect(classifyPanelResponse({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })).toBe('yes')
  })

  it('reports no panel for a non-HTML success or a missing panel', () => {
    expect(classifyPanelResponse({ status: 200, headers: { 'content-type': 'application/json' } })).toBe('no')
    expect(classifyPanelResponse({ status: 404 })).toBe('no')
    expect(classifyPanelResponse({ status: 410 })).toBe('no')
  })

  it('reports an unknown panel state for authorization or upstream errors', () => {
    expect(classifyPanelResponse({ status: 401 })).toBe('unknown')
    expect(classifyPanelResponse({ status: 502 })).toBe('unknown')
  })
})
