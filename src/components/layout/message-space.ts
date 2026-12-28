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
