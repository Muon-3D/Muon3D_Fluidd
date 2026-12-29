export type CoveredDots = { index: number, name: string, x: number, y: number }

/** Run in the page, in one frame with the hit tests. */
export function inspectMenu (el: Element, { dots, index }: { dots: string, index: number }) {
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
  const m = el.closest('.v-menu__content')!.getBoundingClientRect()
  document.querySelectorAll(dots).forEach((other, i) => {
    const o = other.getBoundingClientRect()
    if (o.width && Math.min(o.right, m.right) - Math.max(o.left, m.left) >= 1 && Math.min(o.bottom, m.bottom) - Math.max(o.top, m.top) >= 1) {
      said.push(`over ${i === index ? 'its own' : other.getAttribute('aria-label')} dots: ${[m.left, m.top, m.right, m.bottom].map(Math.round)} on ${[o.left, o.top, o.right, o.bottom].map(Math.round)}`)
    }
  })
  const seen = [...new Set((window as any).__seen as string[])]
  if (seen.length !== 1) said.push(`moved: ${seen.slice(0, 5).join(' | ')}`)
  return { said, covered }
}
