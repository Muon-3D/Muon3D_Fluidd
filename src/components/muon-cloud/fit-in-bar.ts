/**
 * Your library in Control's bar (KAN-14887) is shown only where it takes nothing from anything else: not from the
 * emergency stop, the printer switcher, the search or the product's name. How much room those leave depends on the
 * printer's name and the page, so no width says it; the bar is measured with and without the link. Where it does not
 * fit, the account menu's Library row is the way.
 */
const NEIGHBOURS = '.printer-switch, .printer-switch__name, .suite__product, .app-header__cmd, [data-tid="command-bar-open"], .app-header__stop'

/** Leaves the link shown or hidden, and says which. */
export function fits (link: HTMLElement): boolean {
  const bar = link.closest<HTMLElement>('.app-header')
  if (!bar) return true
  const content = bar.querySelector<HTMLElement>('.v-toolbar__content') ?? bar
  const sizes = () => [
    ...Array.from(bar.querySelectorAll(NEIGHBOURS), el => Math.round(el.getBoundingClientRect().width)),
    content.scrollWidth > content.clientWidth
  ].join()
  link.style.display = 'none'
  const without = sizes()
  link.style.display = ''
  const room = sizes() === without
  if (!room) link.style.display = 'none'
  return room
}

/** Looks again whenever the window or what the bar holds changes. Answers the way to stop looking. */
export function keepWhereItFits (link: HTMLElement): () => void {
  const bar = link.closest<HTMLElement>('.app-header')
  if (!bar) return () => {}
  let frame = 0
  let over = false
  // The bar settles a moment after the window changes (its phone and computer forms, the stop's words), with nothing
  // added to it: the neighbours' own sizes say so. A look ends as it began or with one change, so this comes to rest.
  const sized = typeof ResizeObserver === 'function' ? new ResizeObserver(() => look()) : undefined
  // Each once: observing one again reports it again, and the looking would never end.
  const watched = new WeakSet<Element>()
  const watch = () => [bar, ...Array.from(bar.querySelectorAll(NEIGHBOURS))].forEach(el => {
    if (watched.has(el)) return
    watched.add(el)
    sized?.observe(el)
  })
  const look = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => { watch(); fits(link) })
  }
  watch()
  fits(link)
  // Not styles: hiding the link is one, and would have it look for ever.
  const changes = new MutationObserver(look)
  changes.observe(bar, { childList: true, characterData: true, attributes: true, attributeFilter: ['class'], subtree: true })
  window.addEventListener('resize', look)
  // The wordmark's font changes its width when it arrives.
  document.fonts?.ready.then(() => { if (!over) look() })
  return () => {
    over = true
    cancelAnimationFrame(frame)
    changes.disconnect()
    sized?.disconnect()
    window.removeEventListener('resize', look)
  }
}
