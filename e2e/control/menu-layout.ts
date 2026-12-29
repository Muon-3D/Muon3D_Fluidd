export type CoveredDots = { index: number, name: string, x: number, y: number }

/** Run in the page, in one frame with the hit tests. */
export function inspectMenu (el: Element, { dots, index, switching }: { dots: string, index: number, switching?: boolean }) {
  const covered: CoveredDots[] = []
  const said: string[] = []
  const r = el.getBoundingClientRect()
  if (r.top < 0 || r.left < 0 || r.bottom > window.innerHeight || r.right > document.documentElement.clientWidth) {
    said.push(`off the screen at ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`)
  }
  for (const [x, y] of [[r.width / 2, r.height / 2], [4, 4], [r.width - 4, 4], [4, r.height - 4], [r.width - 4, r.height - 4]]) {
    const top = document.elementFromPoint(r.x + x, r.y + y)
    if (!el.contains(top)) said.push(`under ${top?.tagName}.${top?.getAttribute('class')?.split(' ')[0]} at ${Math.round(x)},${Math.round(y)}`)
  }
  // The menu over any three dots: a second press there would find another printer's stop, or one never meant.
  const panel = el.closest('.v-menu__content')!
  const m = panel.getBoundingClientRect()
  document.querySelectorAll(dots).forEach((other, i) => {
    const o = other.getBoundingClientRect()
    if (o.width && Math.min(o.right, m.right) - Math.max(o.left, m.left) >= 1 && Math.min(o.bottom, m.bottom) - Math.max(o.top, m.top) >= 1) {
      // pinMenu needs 180 × 150 with an 8 px gap. Only the body of a pinned menu can run out
      // of room over Printing now. Never accept the stop itself, the opener or an avoidable overlap.
      const noRoom = Math.max(o.left - m.left, m.right - o.right) < 180 + 8 &&
        Math.max(o.top - 72, window.innerHeight - 12 - o.bottom) < 150 + 8
      const x = o.x + o.width / 2
      const y = o.y + o.height / 2
      if (switching && i !== index && r.bottom <= o.top && noRoom && other.matches('.now--wide .now__menu') &&
        panel.closest('.home-card-menu[data-pinned]') && panel.contains(document.elementFromPoint(x, y))) {
        covered.push({ index: i, name: other.getAttribute('aria-label')!, x, y })
        return
      }
      said.push(`over ${i === index ? 'its own' : other.getAttribute('aria-label')} dots: ${[m.left, m.top, m.right, m.bottom].map(Math.round)} on ${[o.left, o.top, o.right, o.bottom].map(Math.round)}`)
    }
  })
  const seen = [...new Set((window as any).__seen as string[])]
  if (seen.length !== 1) said.push(`moved: ${seen.slice(0, 5).join(' | ')}`)
  return { said, covered }
}
