type Span = Pick<DOMRect, 'left' | 'right'>

/**
 * A fixed column between the buttons that open printer menus. Count every row,
 * even off screen, so scrolling never moves a message under a finger.
 */
export function messageColumn (left: number, width: number, buttons: Span[]) {
  const end = left + width - 12
  const centre = left + width / 2
  let start = left + 12
  let best = { left: start, width: 0 }
  let distance = Infinity
  function consider (right: number) {
    const size = Math.min(620, right - start)
    const x = Math.max(start, Math.min(centre - size / 2, right - size))
    const away = Math.abs(x + size / 2 - centre)
    if (size > best.width || (size === best.width && away < distance)) {
      best = { left: x, width: size }
      distance = away
    }
  }
  for (const button of [...buttons].sort((a, b) => a.left - b.left)) {
    consider(Math.min(end, button.left - 8))
    start = Math.max(start, button.right + 8)
  }
  consider(end)
  return best
}

/** Fixed coordinates are relative to the layout viewport, even with the keyboard up. */
export function visibleRoom (height: number, header: number, tabs: number | undefined, view: Pick<VisualViewport, 'height' | 'offsetTop'> | null) {
  const top = Math.max(header, view?.offsetTop ?? 0)
  const edge = Math.min(height, tabs ?? height, view ? view.offsetTop + view.height : height)
  return { top, bottom: height - edge, height: Math.max(0, edge - top) }
}

const buttons = '.printer-more, [data-stop-menu], [data-tid="printer-page-menu-button"]'
const header = '.app-header'
const tabs = '.app-tab-bar__tabs'
const cards = '.hcard, .printer-tile-grid .tile, .nearby-card'
const pageParts = [buttons, cards, header, tabs, '.muon-content'].join(', ')
const messages = '.stop-notice, .m3-toast, .upload-progress, .v-snack--active, .late-opening'

/** Keep the document as the page's scroller. Dialogs live outside the main
 * column, so they and the page read the same measured inset from the root. */
export function fitMessages (stack: HTMLElement) {
  const root = document.documentElement
  const view = window.visualViewport
  let active = false

  function clear () {
    root.classList.remove('has-control-messages')
    root.style.removeProperty('--message-space')
    root.style.removeProperty('--message-top')
  }

  function measure () {
    const bar = document.querySelector(header)?.getBoundingClientRect()
    const nav = document.querySelector(tabs)?.getBoundingClientRect()
    const room = visibleRoom(window.innerHeight, bar?.bottom ?? 0, nav?.height ? nav.top : undefined, view)
    const last = Array.from(document.querySelectorAll(cards)).pop()
    const spans = Array.from(document.querySelectorAll(buttons))
      .filter(el => !el.closest(header))
      .map(el => el.getBoundingClientRect()).filter(box => box.width)
    const width = Math.min(view?.width ?? Infinity, root.clientWidth || window.innerWidth)
    const column = messageColumn(view?.offsetLeft ?? 0, width, spans)
    stack.style.left = column.left + 'px'
    stack.style.width = column.width + 'px'
    stack.style.setProperty('--covered', room.bottom + 'px')
    stack.style.setProperty('--room', room.height + 'px')
    stack.style.setProperty('--card-height', (last?.getBoundingClientRect().height ?? 0) + 'px')
    const box = stack.getBoundingClientRect()
    root.style.setProperty('--message-space', Math.ceil(window.innerHeight - box.top + 8) + 'px')
    root.style.setProperty('--message-top', room.top + 'px')
    root.classList.add('has-control-messages')
  }

  const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
  function observeParts () {
    size?.disconnect()
    size?.observe(stack, { box: 'border-box' })
    document.querySelectorAll(pageParts).forEach(el => size?.observe(el))
    measure()
  }
  const parts = new MutationObserver(changes => {
    if (changes.some(change => [...change.addedNodes, ...change.removedNodes].some(
      node => node instanceof Element && (node.matches(pageParts) || node.querySelector(pageParts))
    ))) observeParts()
  })

  function watch (on: boolean) {
    if (on === active) return
    active = on
    if (active) {
      parts.observe(document.body, { childList: true, subtree: true })
      window.addEventListener('resize', measure)
      view?.addEventListener('resize', measure)
      view?.addEventListener('scroll', measure)
      observeParts()
    } else {
      parts.disconnect()
      size?.disconnect()
      window.removeEventListener('resize', measure)
      view?.removeEventListener('resize', measure)
      view?.removeEventListener('scroll', measure)
      clear()
    }
  }

  const check = () => watch(!!stack.querySelector(messages))
  const content = new MutationObserver(check)
  content.observe(stack, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
  check()
  return () => {
    content.disconnect()
    watch(false)
  }
}
