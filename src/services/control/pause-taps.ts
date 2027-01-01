export const stopTargets = '.app-header__stop, .header-stop, .stop-notice, [data-stop-row], [data-tid$="-stop"], [data-tid="command-estop"]'

export function pauseTaps () {
  const stop = (event: Event) => {
    if (event.target instanceof Element && event.target.closest(stopTargets)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    // A finger can lift after the 400 ms. Its click still belongs off the controls.
    if (event.type === 'pointerdown' && event.isTrusted) document.body.setPointerCapture?.((event as PointerEvent).pointerId)
  }
  const types = ['pointerdown', 'mousedown', 'touchstart', 'click']
  for (const type of types) window.addEventListener(type, stop, { capture: true, passive: false })
  window.setTimeout(() => {
    for (const type of types) window.removeEventListener(type, stop, true)
  }, 400)
}
