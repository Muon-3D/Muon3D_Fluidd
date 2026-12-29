import { expect, it, vi } from 'vitest'
import { controlRoot } from '../control-root'
import App from '@/App.vue'
import { listenForFrameKey } from '../frame-key'

it('hands only the current frame’s exact word to the page shortcut', () => {
  const frame = document.createElement('iframe')
  document.body.append(frame)
  const source = frame.contentWindow!
  const origin = 'https://example.test'
  const post = vi.spyOn(source, 'postMessage').mockImplementation(() => {})
  const page = { emergencyStop: vi.fn(), foreignPrinterRoute: false }
  const onStopKey = vi.fn((event: KeyboardEvent) => (App as any).options.methods.onStopKey.call(page, event))
  const { pageKey } = controlRoot.provide.call({ onStopKey })
  const off = listenForFrameKey(pageKey, frame, origin)!
  expect(post.mock.calls).toEqual([['muon3d-key-listening', origin]])
  const send = (data: unknown = 'muon3d-stop', from = source, at = origin) =>
    window.dispatchEvent(new MessageEvent('message', { source: from, origin: at, data }))
  send('muon3d-stop', window)
  send('muon3d-stop', source, origin + '.invalid')
  send('muon3d-stop', source, 'null')
  for (const word of ['muon3d-stop ', 'move', 'heat', 'start', ['muon3d-stop'], { type: 'muon3d-stop' }, null]) send(word)
  expect(onStopKey).not.toHaveBeenCalled()
  send()
  send()
  expect(page.emergencyStop).toHaveBeenCalledTimes(2)
  page.foreignPrinterRoute = true
  send()
  expect(onStopKey).toHaveBeenCalledTimes(3)
  expect(page.emergencyStop).toHaveBeenCalledTimes(2)
  off()
  send()
  expect(onStopKey).toHaveBeenCalledTimes(3)
  frame.remove()
})
