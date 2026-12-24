/** Below the top bar. */
const UNDER_BAR = 72
/** The stop's row, finger-sized. */
const STOP_ROW = 44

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
  // Never off the window: a tall menu on a scrolled page can be drawn with its top (and the stop, its first row) above it.
  // Under the top bar where there is room, as the card menu's own scrolling does; and the stop's row inside the bottom.
  const least = window.innerHeight - UNDER_BAR - below >= 96 ? UNDER_BAR : 8
  const top = Math.min(Math.max(least, at.top), Math.max(8, window.innerHeight - STOP_ROW - 8))
  set(top, at.left)
  menu.style.setProperty('--pin-width', `${at.width}px`)
  // Room for the list under it, never past the window's bottom: what does not fit scrolls inside, under the stop.
  const room = Math.min(Math.max(96, window.innerHeight - top - below), Math.max(STOP_ROW, window.innerHeight - top - 8))
  menu.style.setProperty('--pin-room', `${room}px`)
  menu.setAttribute('data-pinned', '')
  // Inside a transformed parent, "fixed" counts from that parent: put right before anything is drawn.
  const now = menu.getBoundingClientRect()
  if (Math.abs(now.top - top) > 0.5 || Math.abs(now.left - at.left) > 0.5) set(2 * top - now.top, 2 * at.left - now.left)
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
