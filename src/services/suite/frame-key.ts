export type PageKey = (event: KeyboardEvent) => void

/** A single shortcut for the visible frame. Call the page handler directly,
 * without dispatching a key to other listeners or taking input from the message. */
export function listenForFrameKey (key: PageKey | undefined, frame: HTMLIFrameElement, origin: string) {
  const source = frame.contentWindow
  if (!key || !source) return
  const receive = (event: MessageEvent) => {
    if (event.source !== source || event.origin !== origin || event.data !== 'muon3d-stop' ||
        !frame.isConnected || source !== frame.contentWindow) return
    key(new KeyboardEvent('keydown', { key: 'E', ctrlKey: true, shiftKey: true, cancelable: true }))
  }
  window.addEventListener('message', receive)
  source.postMessage('muon3d-key-listening', origin)
  return () => window.removeEventListener('message', receive)
}
