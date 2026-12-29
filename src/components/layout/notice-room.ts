import { clearPlace } from '@/util/clear-place'
import { HANDS_OFF_MS, layer, noticePress, stops } from './notice-press'

// A 40px action row and at least 40px of text, plus padding and gap.
const MIN_HEIGHT = 96
// A line of the scrollable title above the same actions.
const COMPACT_HEIGHT = 80
const dots = '.printer-more, [data-stop-menu], [data-tid="printer-page-menu-button"]'

const menus = '[data-pinned], .menu-with-stop'
const closes = '.command-bar__close, :is(.v-dialog__content, .v-menu__content) [aria-label="Close"]'
const parts = `.app-header, ${menus}, ${dots}`

/** Only a row still behind the notice at the very top of the page needs a column.
 * Use page coordinates so reading further down never shifts the notice. */
function column (start: number, end: number, top: number, height: number) {
  const centre = (start + end) / 2
  const rows = Array.from(document.querySelectorAll(dots))
    .filter(el => !el.closest(`.app-header, ${layer}`))
    .map(el => el.getBoundingClientRect()).filter(r => r.width)
  const spans = []
  for (const row of rows) {
    const room = Math.floor(row.top + window.scrollY - top - 8)
    if (room >= MIN_HEIGHT) height = Math.min(height, room)
    else if (row.bottom + window.scrollY > top) spans.push(row)
  }
  return { ...beside(spans, start, end, centre, 620), height }
}

function beside (spans: DOMRect[], start: number, end: number, centre: number, limit: number) {
  spans.sort((a, b) => a.left - b.left)
  let left = start
  let width = 0
  for (const span of [...spans, { left: end + 8, right: end }]) {
    const room = Math.min(end, span.left - 8) - start
    if (room > width) {
      width = Math.min(limit, room)
      left = Math.max(start, Math.min(centre - width / 2, start + room - width))
    }
    start = Math.max(start, span.right + 8)
  }
  return { left, width }
}

/** A long menu can scroll under its sticky first row. Keep its horizontal anchor
 * and take the tallest gap below the notice, unless even the first row needs
 * a different column. Never overwrite the pin saved by the opener. */
function fitMenu (menu: HTMLElement, box: DOMRect, edge: number, bottom: number, dots: DOMRect[], left: number, right: number) {
  let top = edge
  let room = 0
  let start = edge
  for (const r of dots) {
    if (r.right <= box.left || r.left >= box.right || r.bottom <= start || r.top >= bottom) continue
    const gap = r.top - 8 - start
    if (gap > room) {
      top = start
      room = gap
    }
    start = Math.max(start, r.bottom + 8)
  }
  if (bottom - start > room) {
    top = start
    room = bottom - start
  }
  if (room < MIN_HEIGHT) {
    const across = dots.filter(r => r.bottom > edge && r.top < bottom)
    const space = beside(across, left + 8, right - 8, box.left + box.width / 2, box.width)
    if (space.width) {
      menu.style.translate = (space.left - box.left) + 'px'
      if (space.width < box.width) {
        menu.style.setProperty('min-inline-size', '0', 'important')
        menu.style.setProperty('max-inline-size', space.width + 'px', 'important')
      }
      top = edge
      room = bottom - edge
    }
  }
  menu.style.setProperty('--layer-top', top + 'px')
  menu.style.setProperty('--layer-room', room + 'px')
  menu.setAttribute('data-notice-layer', '')
}

function releaseMenu (menu: HTMLElement) {
  if (!menu.hasAttribute('data-notice-layer')) return
  menu.removeAttribute('data-notice-layer')
  for (const property of ['--layer-top', '--layer-room', 'translate', 'min-inline-size', 'max-inline-size']) {
    menu.style.removeProperty(property)
  }
}

/** Fixed coordinates are relative to the layout viewport, including when the keyboard pans the page. */
export function noticeRoom () {
  const root = document.documentElement
  const view = window.visualViewport
  let notice: HTMLElement | null = null
  const press = noticePress()
  const down = new Set<number>()
  const pressed = new Set<Element>()
  let until = 0
  let timer = 0
  let pending = false

  function clear () {
    document.querySelectorAll<HTMLElement>('[data-notice-layer]').forEach(releaseMenu)
    root.classList.remove('has-notice')
    root.style.removeProperty('--notice-edge')
    root.style.removeProperty('--notice-bottom')
  }

  let lastEdge = 0
  let lastBottom = 0
  function fitMenus () {
    if (!notice || !root.classList.contains('has-notice')) return
    const edge = parseFloat(root.style.getPropertyValue('--notice-edge')) + 8
    const bottom = parseFloat(root.style.getPropertyValue('--notice-bottom'))
    const moved = lastEdge !== edge || lastBottom !== bottom
    lastEdge = edge
    lastBottom = bottom
    const left = view?.offsetLeft ?? 0
    const right = Math.min(root.clientWidth || window.innerWidth, view ? left + view.width : Infinity)
    const open = document.querySelectorAll<HTMLElement>(menus)
    let buttons: DOMRect[] | undefined
    for (const menu of open) {
      if (!moved && menu.hasAttribute('data-notice-layer') && menu.getBoundingClientRect().width) continue
      releaseMenu(menu)
      const box = menu.getBoundingClientRect()
      if (!box.width) continue
      buttons ??= Array.from(document.querySelectorAll('.printer-more'), el => el.getBoundingClientRect())
        .filter(r => r.width).sort((a, b) => a.top - b.top)
      fitMenu(menu, box, edge, bottom, buttons, left, right)
    }
  }

  function measure (event?: Event) {
    const held = down.size || Date.now() < until
    const inset = root.classList.contains('has-notice')
    // The keyboard can take away a temporary gap while a layer is held.
    // Never move a notice that is itself being pressed.
    const refit = event && !inset && notice && ![...pressed].some(el => notice?.contains(el))
    if (held && !refit && (notice ? notice.style.height : inset)) {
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
    // Keep most of the window available for the next layer even with the keyboard up.
    const limit = Math.min(176, Math.max(MIN_HEIGHT, Math.floor((bottom - top) * 0.35)))
    let y = top + 8
    const layout = column(start + 12, end - 12, y, limit)
    const { left, width } = layout
    let height = layout.height

    // A layer already being pressed keeps its position. Use free space for
    // the first frame too, without waiting to show or announce the notice.
    const targets = [...pressed].filter(el => el.isConnected && el.closest(layer))
    if (held && targets.length) {
      const protectedRows = Array.from(document.querySelectorAll(`${stops}, ${closes}, ${menus}`))
      const keep = protectedRows.map(el => el.getBoundingClientRect()).filter(r => r.height)
      const all = [...keep, ...targets.map(el => el.getBoundingClientRect())]
      const place = (height: number, rows: DOMRect[]) =>
        clearPlace({ left, right: left + width, height }, { top, bottom }, rows)
      // First keep every landing free, then let harmless rows give way.
      // With no gap even for one line, move the layer below the compact notice.
      for (const [h, rows] of [[height, all], [MIN_HEIGHT, all], [MIN_HEIGHT, keep], [COMPACT_HEIGHT, keep]] as const) {
        height = h
        const free = place(h, rows)
        if (free === null) continue
        pending = true
        y = free
        break
      }
    }

    const arriving = !notice.style.height
    Object.assign(notice.style, { left: left + 'px', width: width + 'px', top: y + 'px', height: height + 'px' })
    const bounds = notice.getBoundingClientRect()
    if (arriving) press.arrive(bounds)
    const edge = Math.ceil(bounds.bottom)
    root.style.setProperty('--notice-edge', edge + 'px')
    root.style.setProperty('--notice-bottom', bottom + 'px')
    if (!pending) root.classList.add('has-notice')
    fitMenus()
  }

  // Listen even while idle, so a landing just before the first render counts.
  function release (event?: PointerEvent) {
    if (event) {
      press.lift(event, pending)
      down.delete(event.pointerId)
    }
    if (down.size || Date.now() < until) return
    pressed.clear()
    if (!pending) return
    pending = false
    measure()
  }

  function land (event: PointerEvent) {
    press.land(event)
    down.add(event.pointerId)
    if (event.target instanceof Element) {
      pressed.add(event.target.closest('button, [role="menuitem"], [role="option"]') ?? event.target)
    }
    until = Date.now() + HANDS_OFF_MS
    window.clearTimeout(timer)
    timer = window.setTimeout(release, HANDS_OFF_MS)
  }

  function blur () {
    press.reset()
    down.clear()
    release()
  }

  const options = { passive: true, capture: true }
  window.addEventListener('pointerdown', land, options)
  window.addEventListener('pointerup', release, options)
  window.addEventListener('pointercancel', release, options)
  window.addEventListener('blur', blur)

  const size = typeof ResizeObserver === 'undefined'
    ? null
    : new ResizeObserver(entries => {
      // A detached list menu can still be display:none when it joins the page.
      if (entries?.some(entry => entry.target.matches(menus))) fitMenus()
      measure()
    })
  function observe () {
    if (!notice) return
    size?.disconnect()
    size?.observe(notice, { box: 'border-box' })
    // pinMenu reads back its position synchronously after attaching. Apply
    // the inset after both reads, before paint, so its saved position survives.
    document.querySelectorAll(parts).forEach(el => size?.observe(el))
    measure()
    fitMenus()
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
      press.destroy()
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
