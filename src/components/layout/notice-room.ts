import { clearPlace } from '@/util/clear-place'

const HANDS_OFF_MS = 600
// A 40px action row and at least 40px of text, plus padding and gap.
const MIN_HEIGHT = 96
const dots = '.printer-more, [data-stop-menu], [data-tid="printer-page-menu-button"]'
const layer = '.v-dialog__content, .v-menu__content, .home-card-menu'
const parts = `.app-header, [data-pinned], ${dots}`

/** Count even the rows off screen, so scrolling never moves the actions. */
function column (start: number, end: number) {
  const centre = (start + end) / 2
  const spans = Array.from(document.querySelectorAll(dots))
    .filter(el => !el.closest(`.app-header, ${layer}`))
    .map(el => el.getBoundingClientRect()).filter(r => r.width)
    .sort((a, b) => a.left - b.left)
  let left = start
  let width = 0
  for (const span of [...spans, { left: end + 8, right: end }]) {
    const room = Math.min(end, span.left - 8) - start
    if (room > width) {
      width = Math.min(620, room)
      left = Math.max(start, Math.min(centre - width / 2, start + room - width))
    }
    start = Math.max(start, span.right + 8)
  }
  return { left, width }
}

/** Fixed coordinates are relative to the layout viewport, including when the keyboard pans the page. */
export function noticeRoom () {
  const root = document.documentElement
  const view = window.visualViewport
  let notice: HTMLElement | null = null
  const down = new Set<number>()
  const pressed = new Set<Element>()
  let until = 0
  let timer = 0
  let pending = false

  function clear () {
    document.querySelectorAll('[data-notice-layer]').forEach(el => el.removeAttribute('data-notice-layer'))
    root.classList.remove('has-notice')
    root.style.removeProperty('--notice-edge')
    root.style.removeProperty('--notice-bottom')
  }

  function measure () {
    const held = down.size || Date.now() < until
    if (held && (notice ? notice.style.height : root.classList.contains('has-notice'))) {
      pending = true
      return
    }
    if (!notice) return clear()
    pending = false
    const bar = document.querySelector('.app-header')?.getBoundingClientRect().bottom ?? 0
    const top = Math.max(bar, view?.offsetTop ?? 0)
    const bottom = Math.min(window.innerHeight, view ? view.offsetTop + view.height : Infinity)
    const start = view?.offsetLeft ?? 0
    const end = Math.min(root.clientWidth || window.innerWidth, view ? start + view.width : Infinity)
    const { left, width } = column(start + 12, end - 12)
    // Keep most of the window available for the next layer even with the keyboard up.
    let height = Math.min(176, Math.max(MIN_HEIGHT, Math.floor((bottom - top) * 0.35)))
    let y = top + 8

    // A layer already being pressed keeps its position. Use free space for
    // the first frame too, without waiting to show or announce the notice.
    const targets = [...pressed].filter(el => el.isConnected && el.closest(layer))
    if (held && targets.length) {
      const keep = [...targets, ...document.querySelectorAll('[data-action="estop"], [data-tid="estop"], [data-tid="command-estop"], .command-bar__close')]
        .map(el => el.getBoundingClientRect()).filter(r => r.height)
      for (const h of [height, MIN_HEIGHT]) {
        const free = clearPlace({ left, right: left + width, height: h }, { top, bottom }, keep)
        if (free === null) continue
        pending = true
        y = free
        height = h
        break
      }
    }

    Object.assign(notice.style, { left: left + 'px', width: width + 'px', top: y + 'px', height: height + 'px' })
    const edge = Math.ceil(notice.getBoundingClientRect().bottom)
    root.style.setProperty('--notice-edge', edge + 'px')
    root.style.setProperty('--notice-bottom', bottom + 'px')
    if (!pending) root.classList.add('has-notice')
  }

  // Listen even while idle, so a landing just before the first render counts.
  function release (event?: PointerEvent) {
    if (event) down.delete(event.pointerId)
    if (down.size || Date.now() < until) return
    pressed.clear()
    if (!pending) return
    pending = false
    measure()
  }

  function land (event: PointerEvent) {
    down.add(event.pointerId)
    if (event.target instanceof Element) {
      pressed.add(event.target.closest('button, [role="menuitem"], [role="option"]') ?? event.target)
    }
    until = Date.now() + HANDS_OFF_MS
    window.clearTimeout(timer)
    timer = window.setTimeout(release, HANDS_OFF_MS)
  }

  function blur () {
    down.clear()
    release()
  }

  const options = { passive: true, capture: true }
  window.addEventListener('pointerdown', land, options)
  window.addEventListener('pointerup', release, options)
  window.addEventListener('pointercancel', release, options)
  window.addEventListener('blur', blur)

  const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
  function observe () {
    if (!notice) return
    size?.disconnect()
    size?.observe(notice, { box: 'border-box' })
    // pinMenu reads back its position synchronously after attaching. Apply
    // the inset after both reads, before paint, so its saved position survives.
    document.querySelectorAll(parts).forEach(el => {
      if (el.hasAttribute('data-pinned')) el.setAttribute('data-notice-layer', '')
      else size?.observe(el)
    })
    measure()
  }
  const changes = new MutationObserver(records => {
    if (records.some(r => [...r.addedNodes, ...r.removedNodes].some(
      n => n instanceof Element && (n.matches(parts) || n.querySelector(parts))
    ))) observe()
  })

  function show (el: HTMLElement | null) {
    if (notice === el) return
    notice = el
    if (notice) {
      changes.observe(document.body, { childList: true, subtree: true })
      window.addEventListener('resize', measure)
      view?.addEventListener('resize', measure)
      view?.addEventListener('scroll', measure)
      observe()
    } else {
      changes.disconnect()
      size?.disconnect()
      window.removeEventListener('resize', measure)
      view?.removeEventListener('resize', measure)
      view?.removeEventListener('scroll', measure)
      measure()
    }
  }

  return {
    show,
    destroy () {
      show(null)
      window.clearTimeout(timer)
      window.removeEventListener('pointerdown', land, options)
      window.removeEventListener('pointerup', release, options)
      window.removeEventListener('pointercancel', release, options)
      window.removeEventListener('blur', blur)
      clear()
    }
  }
}
