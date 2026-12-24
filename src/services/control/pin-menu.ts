/**
 * Holds an open menu that has the emergency stop where it was drawn (KAN-13215): fixed on the screen, so nothing that
 * changes or scrolls on the page moves it, and a list that grows is shortened at its bottom. `below` is kept free there.
 */
export function pinMenu (menu: HTMLElement, below = 12): boolean {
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
  // Inside a transformed parent, "fixed" counts from that parent: put right before anything is drawn.
  const now = menu.getBoundingClientRect()
  if (Math.abs(now.top - at.top) > 0.5 || Math.abs(now.left - at.left) > 0.5) set(2 * at.top - now.top, 2 * at.left - now.left)
  return true
}

/**
 * Keeps the page as long, and where it is, while a menu with the stop is open: a menu taken out of the page, or a row
 * that leaves it, would otherwise move the page under the menu. Returns the release.
 */
export function holdPage (): () => void {
  const root = document.documentElement
  const was = { minHeight: root.style.minHeight, anchor: root.style.overflowAnchor }
  root.style.minHeight = `${root.scrollHeight}px`
  root.style.overflowAnchor = 'none'
  return () => {
    root.style.minHeight = was.minHeight
    root.style.overflowAnchor = was.anchor
  }
}

export function unpinMenu (menu: HTMLElement) {
  menu.removeAttribute('data-pinned')
}
