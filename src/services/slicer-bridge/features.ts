import Vue from 'vue'
import { parseHello } from './vendor/printer-client/bridge/protocol'
import { configuredSlicerUrl, CROSS_ORIGIN_SANDBOX } from './slicerUrl'

/**
 * What the slicer this page frames says it can do (its hello's `features`,
 * printer-bridge/1), so a page offers only that: null until it has said.
 * Slice notes it when it opens the slicer. A page that has to know before
 * then asks (askSlicerFeatures).
 */
export const slicerFeatures = Vue.observable({ list: null as readonly string[] | null, asking: false })

/** How long a slicer asked in the background has to say hello. */
const ASK_WAIT_MS = 20_000

let asked: { done: Promise<void>, stop: () => void } | null = null

export function noteSlicerFeatures (features: readonly string[]) {
  slicerFeatures.list = [...features]
}

/**
 * Loads the slicer in a frame nobody sees, reads the first thing it says (its
 * hello, which it posts as its page starts) and takes the frame away. It is
 * never welcomed, so it hears of no printer. Its files are then in the
 * browser for when Slice opens. No answer in time: still not known, and the
 * next call asks again.
 */
export function askSlicerFeatures (url: URL | null = configuredSlicerUrl()): Promise<void> {
  if (slicerFeatures.list || !url) return Promise.resolve()
  if (asked) return asked.done
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.referrerPolicy = 'no-referrer'
  if (url.origin !== window.location.origin) frame.setAttribute('sandbox', CROSS_ORIGIN_SANDBOX)
  frame.style.cssText = 'position:fixed;width:1px;height:1px;border:0;opacity:0;pointer-events:none'
  let stop = () => {}
  const done = new Promise<void>((resolve) => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.origin !== url.origin) return
      const hello = parseHello(event.data)
      if (!hello) return
      noteSlicerFeatures(hello.features ?? [])
      stop()
    }
    const timer = setTimeout(() => stop(), ASK_WAIT_MS)
    stop = () => {
      clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      frame.remove()
      slicerFeatures.asking = false
      asked = null
      resolve()
    }
    window.addEventListener('message', onMessage)
  })
  asked = { done, stop }
  slicerFeatures.asking = true
  document.body.appendChild(frame)
  frame.src = url.href
  return done
}

/** Forgets what the slicer said (tests). */
export function resetSlicerFeatures () {
  asked?.stop()
  slicerFeatures.list = null
}
