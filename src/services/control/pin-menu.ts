import { holdPlaces } from '@/services/printers-page/places'

/**
 * Holds an open menu that has the emergency stop where it was drawn (KAN-13215): fixed on the screen, so nothing that
 * changes or scrolls on the page moves it, and a list that grows is shortened at its bottom. `below` is kept free there.
 * With `root` it is drawn there from now on. One that would run below the window stands higher instead, but never with its
 * first entry above `least`: the page itself does not move, so what is under the finger stays under it.
 */
export function pinMenu (menu: HTMLElement, below = 12, root: Element | null = null, least = 12): boolean {
  const at = menu.getBoundingClientRect()
  // Not laid out: nothing to hold.
  if (!at.width) return false
  const wanted = Math.max(least, Math.min(at.top, window.innerHeight - below - at.height))
  const set = (top: number, left: number) => {
    menu.style.setProperty('--pin-top', `${top}px`)
    menu.style.setProperty('--pin-left', `${left}px`)
  }
  set(wanted, at.left)
  menu.style.setProperty('--pin-width', `${at.width}px`)
  menu.style.setProperty('--pin-room', `${Math.max(96, window.innerHeight - wanted - below)}px`)
  menu.setAttribute('data-pinned', '')
  root?.appendChild(menu)
  // Inside a transformed parent, "fixed" counts from that parent: put right before anything is drawn.
  const now = menu.getBoundingClientRect()
  if (Math.abs(now.top - wanted) > 0.5 || Math.abs(now.left - at.left) > 0.5) set(2 * wanted - now.top, 2 * at.left - now.left)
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
