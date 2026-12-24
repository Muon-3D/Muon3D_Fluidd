import { holdPlaces } from '@/services/printers-page/places'

/** The least a menu is narrowed to, and shortened to, to keep off another printer's three dots. */
const LEAST_WIDTH = 180
const LEAST_HEIGHT = 150
/** Between a menu and what it keeps off. */
const GAP = 8

interface Room {
  /** Kept free at the bottom of the window. */
  below?: number;
  /** The first entry is never above this. */
  least?: number;
  /** Where the menu is drawn from now on. */
  root?: Element | null;
  /** Other printers' three dots: the menu lies over none of them while there is any room beside, below or above. */
  avoid?: DOMRect[];
}

/**
 * Holds an open menu that has the emergency stop where it was drawn (KAN-13215): fixed on the screen, so nothing that
 * changes or scrolls on the page moves it, and a list that grows is shortened at its bottom. One that would run below the
 * window stands higher instead: the page itself does not move, so what is under the finger stays under it.
 */
export function pinMenu (menu: HTMLElement, { below = 12, least = 12, root = null, avoid = [] }: Room = {}): boolean {
  const at = menu.getBoundingClientRect()
  // Not laid out: nothing to hold.
  if (!at.width) return false
  let bottom = window.innerHeight - below
  let top = Math.max(least, Math.min(at.top, bottom - at.height))
  let { left, right } = at
  for (const dots of avoid) {
    if (dots.right <= left || dots.left >= right || dots.bottom <= top || dots.top >= Math.min(bottom, top + at.height)) continue
    const beside = [{ left: dots.right + GAP, right }, { left, right: dots.left - GAP }].sort((a, b) => (b.right - b.left) - (a.right - a.left))[0]
    if (beside.right - beside.left >= LEAST_WIDTH) ({ left, right } = beside)
    else if (dots.bottom + GAP <= at.top && bottom - dots.bottom - GAP >= LEAST_HEIGHT) top = Math.max(top, dots.bottom + GAP)
    else if (dots.top - GAP - top >= LEAST_HEIGHT) bottom = dots.top - GAP
  }
  const set = (top: number, left: number) => {
    menu.style.setProperty('--pin-top', `${top}px`)
    menu.style.setProperty('--pin-left', `${left}px`)
  }
  set(top, left)
  menu.style.setProperty('--pin-width', `${right - left}px`)
  menu.style.setProperty('--pin-room', `${Math.max(96, bottom - top)}px`)
  menu.setAttribute('data-pinned', '')
  root?.appendChild(menu)
  // Inside a transformed parent, "fixed" counts from that parent: put right before anything is drawn.
  const now = menu.getBoundingClientRect()
  if (Math.abs(now.top - top) > 0.5 || Math.abs(now.left - left) > 0.5) set(2 * top - now.top, 2 * left - now.left)
  return true
}

/** How many open menus hold the page, and what it had before the first of them. */
let holders = 0
let before = { minHeight: '', anchor: '' }

/**
 * Keeps the page as long, and where it is, while a menu with the stop is open: a menu taken out of the page, or a row
 * that leaves it, would otherwise move the page under the menu. Returns the release. One menu may open before the last
 * one has closed: the page is let go with the last. The printers keep their places meanwhile, too (places.ts).
 */
export function holdPage (): () => void {
  const release = holdPlaces()
  const { style, scrollHeight } = document.documentElement
  if (!holders++) before = { minHeight: style.minHeight, anchor: style.overflowAnchor }
  style.minHeight = `${scrollHeight}px`
  style.overflowAnchor = 'none'
  let held = true
  return () => {
    if (!held) return
    held = false
    release()
    if (--holders) return
    style.minHeight = before.minHeight
    style.overflowAnchor = before.anchor
  }
}
