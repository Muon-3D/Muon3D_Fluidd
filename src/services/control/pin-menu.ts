/**
 * Holds an open menu that has the emergency stop where it was drawn (KAN-13215): fixed on the screen, so nothing that
 * changes or scrolls on the page moves it, and a list that grows is shortened at its bottom. `below` is kept free there.
 * With `root` it is drawn there from now on, in the same place on the screen.
 */
export function pinMenu (menu: HTMLElement, below = 12, root: Element | null = null): boolean {
  const at = menu.getBoundingClientRect()
  // Not laid out: nothing to hold.
  if (!at.width) return false
  const set = (top: number, left: number) => {
    menu.style.setProperty('--pin-top', `${top}px`)
    menu.style.setProperty('--pin-left', `${left}px`)
  }
  set(at.top, at.left)
  menu.style.setProperty('--pin-width', `${at.width}px`)
  menu.style.setProperty('--pin-room', `${Math.max(96, window.innerHeight - at.top - below)}px`)
  menu.setAttribute('data-pinned', '')
  root?.appendChild(menu)
  // Inside a transformed parent, "fixed" counts from that parent: put right before anything is drawn.
  const now = menu.getBoundingClientRect()
  if (Math.abs(now.top - at.top) > 0.5 || Math.abs(now.left - at.left) > 0.5) set(2 * at.top - now.top, 2 * at.left - now.left)
  return true
}

/** How many open menus hold the page, and what it had before the first of them. */
let holders = 0
let before = { minHeight: '', anchor: '' }

/**
 * Keeps the page as long, and where it is, while a menu with the stop is open: a menu taken out of the page, or a row
 * that leaves it, would otherwise move the page under the menu. Returns the release. One menu may open before the last
 * one has closed: the page is let go with the last.
 */
export function holdPage (): () => void {
  const { style, scrollHeight } = document.documentElement
  if (!holders++) before = { minHeight: style.minHeight, anchor: style.overflowAnchor }
  style.minHeight = `${scrollHeight}px`
  style.overflowAnchor = 'none'
  let held = true
  return () => {
    if (!held) return
    held = false
    if (--holders) return
    style.minHeight = before.minHeight
    style.overflowAnchor = before.anchor
  }
}
