import { describe, expect, it, vi } from 'vitest'
import { PanelBridge, type BridgeHost } from '../bridge'
import { HELLO_TYPE } from '../protocol'

/** What the bridge says of a hello with these extra fields. */
function greet (extra: Record<string, unknown>, version = 2) {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  document.body.appendChild(frame)
  const onHello = vi.fn()
  const bridge = new PanelBridge(frame, { status: () => ({}), connectionId: () => 1 } as unknown as BridgeHost, { onHello })
  window.dispatchEvent(new MessageEvent('message', { data: { type: HELLO_TYPE, version, ...extra }, origin: 'null', source: frame.contentWindow as Window }))
  bridge.dispose()
  frame.remove()
  return onHello
}

describe('the hello\'s pressNeedsTarget', () => {
  it('lets input through only when it is exactly true', () => {
    expect(greet({ pressNeedsTarget: true })).toHaveBeenCalledWith(true)
  })

  it.each([{}, { pressNeedsTarget: 'true' }, { pressNeedsTarget: 1 }, { pressNeedsTarget: false }, { pressNeedsTarget: null }])('keeps %j view only', extra => {
    for (const version of [1, 2]) expect(greet(extra, version)).toHaveBeenCalledWith(false)
  })
})
