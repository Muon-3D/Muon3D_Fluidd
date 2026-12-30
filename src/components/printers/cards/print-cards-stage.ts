/**
 * The pictures of the cards and their playing: loaded after the page has painted. It draws the still picture first, plays
 * the journey once per visit after the page stands still, and a card's own scene while it is pointed at or focused.
 * Nothing moves unless quiet.ts says every printer is known to be doing nothing; no frame is queued otherwise.
 */
import { pageStill } from '@/services/startup/idle'
import type { PrintersPage } from '@/services/printers-page/model'
import { createFilm, type Cell, type Film, type Pose } from './film.js'
import pieces from './pieces.json'
import atlasUrl from './print-cards-atlas.png'
import { factsOf, type StoreLike } from './facts'
import { verdict, type Verdict } from './quiet'

export interface StageHost {
  page: () => PrintersPage
  store: StoreLike
  light: () => boolean
  small: () => boolean
}

export interface Stage {
  /** Read by the page's own watcher, so that a change stops the pictures at once. */
  verdict (): Verdict
  sync (): void
  destroy (): void
}

/** The journey is offered once, however often the page is opened in this visit. */
let shown = false

export function forgetVisit () {
  shown = false
}

/** An open menu or dialog, wherever it is on the page. */
const OVERLAYS = '[role="menu"], [role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open], ' +
  '.v-dialog__content--active, .menuable__content__active, .v-overlay--active, [aria-haspopup][aria-expanded="true"]'

export function overlayOpen (doc: Document = document): boolean {
  return Array.from(doc.querySelectorAll(OVERLAYS)).some(el => el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility !== 'hidden')
}

export function mountStage (root: HTMLElement, host: StageHost): Stage {
  const deck = root.querySelector<HTMLElement>('.print-cards__deck')!
  const links = Array.from(deck.querySelectorAll<HTMLElement>('.print-card'))
  const canvases = links.map(link => link.querySelector('canvas')!)
  const captions = links.map(link => link.querySelector<HTMLElement>('.print-card__copy')!)
  const route = root.querySelector('[data-route]')!
  const reducedQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  const reduced = () => !!reducedQuery?.matches || document.documentElement.classList.contains('m3d-reduced-motion')
  const image = new Image()
  image.src = atlasUrl
  const film: Film = createFilm(image, pieces.sprites, pieces.slicing,
    (width, height) => Object.assign(document.createElement('canvas'), { width, height }))

  let contexts: CanvasRenderingContext2D[] = []
  let ready = false
  let gone = false
  let visible = false
  let whole = false
  let still = false
  let light = host.light()
  let current: { solo: number, start: number | null, length: number, pose?: Pose } | null = null
  let raf = 0
  let cells: Cell[] = []
  let dimensions: number[] = []
  let previous: Pose['views'] = []
  const moving: boolean[] = []
  const shifts: number[] = []
  const tones: number[] = []
  let touched = false
  let keyboard = false

  const facts = () => verdict(factsOf(host.page(), host.store))
  const exposed = () => !document.hidden && !host.small()
  const eligible = () => ready && !gone && !reduced() && exposed() && whole && facts() === 'idle' && !overlayOpen()

  // With no motion, one thin line says which card leads to which.
  function drawRoute (width: number, height: number) {
    route.setAttribute('viewBox', `0 0 ${width} ${height}`)
    const nodes = cells.map(c => [c.left + c.cx, c.top + c.height - (c.phone ? 4.5 : 5.5)])
    const [a, b, c, d] = nodes
    let line = `M${a.join(' ')}H${b[0]}`
    if (cells[0].phone) {
      const y = (cells[1].top + cells[1].height + cells[2].top) / 2
      const x = cells[2].left + 6
      const right = cells[1].left + cells[1].width - 6
      line += ` H${right - 4}q4 0 4 4V${y - 3}q0 3 -4 3H${x + 4}q-4 0 -4 4V${c[1] - 6}q0 6 6 6H${c[0]}`
    } else line += ` H${c[0]}`
    line += ` H${d[0]}`
    const arrows = cells.slice(0, 3).map((item, i) => {
      if (i === 1 && item.phone) return ''
      const x = item.left + item.width + (cells[i + 1].left - item.left - item.width) / 2
      return `M${x - 2.5} ${nodes[i][1] - 2.5}l3.5 2.5-3.5 2.5`
    }).join('')
    route.innerHTML = `<path stroke="currentColor" stroke-width="1" stroke-linejoin="round" d="${line}${arrows}"/>` +
      nodes.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.25" fill="currentColor"/>`).join('')
  }

  // Layout is read here, never in a frame.
  function measure () {
    if (!ready || !exposed()) return
    const box = deck.getBoundingClientRect()
    const rects = links.map(link => link.getBoundingClientRect())
    const labels = captions.map(label => label.getBoundingClientRect())
    if (!box.width || !rects[0].width) return
    // film.js speaks of whole screen widths: the deck and its two 24 px margins.
    const device = box.width + 48
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const sizes = [box.width, box.height, ratio]
    const mapped = rects.map((r, i) => {
      const label = labels[i]
      const h = label.height
      const copy = { left: label.left - r.left, right: label.right - r.left, top: (r.height - h) / 2, bottom: (r.height + h) / 2 }
      sizes.push(r.left - box.left, r.top - box.top, r.width, r.height, copy.left, copy.right, h)
      return film.cell({ left: r.left - box.left, top: r.top - box.top, width: r.width, height: r.height, copy }, device)
    })
    if (dimensions.length === sizes.length && sizes.every((n, i) => n === dimensions[i])) return
    dimensions = sizes
    cells = mapped.map(cell => ({ ...cell, ratio }))
    film.forget()
    contexts = canvases.map(canvas => canvas.getContext('2d')!)
    if (!contexts.every(Boolean)) {
      contexts = []
      return
    }
    cells.forEach(({ width, height }, i) => {
      const px = Math.round(width * ratio)
      const py = Math.round(height * ratio)
      if (canvases[i].width !== px) canvases[i].width = px
      if (canvases[i].height !== py) canvases[i].height = py
      contexts[i].setTransform(px / width, 0, 0, py / height, 0, 0)
      contexts[i].imageSmoothingQuality = 'medium'
    })
    film.prepare(contexts[2], cells)
    previous = []
    drawRoute(box.width, box.height)
  }

  function changed (view: Record<string, unknown>, last?: Record<string, unknown>) {
    return !last || Object.keys(view).some(key => view[key] !== last[key])
  }

  function decorate (i: number, dy: number, tone: number) {
    if (tones[i] !== tone) {
      canvases[i].style.opacity = tone === 1 ? '' : String(tone)
      tones[i] = tone
    }
    if (shifts[i] !== dy) {
      captions[i].style.transform = dy ? `translateY(${dy}px)` : ''
      shifts[i] = dy
    }
  }

  function draw (pose: Pose) {
    if (!ready || !visible || !exposed() || !contexts.length) return
    const { flight, views, emphasis } = pose
    const part = flight && film.transfer(flight, cells)
    for (let i = 0; i < 4; i++) {
      const tile = cells[i]
      const travel = flight && part && (i === flight.from || i === flight.to) &&
        part.x + 60 * part.scale >= tile.left && part.x - 60 * part.scale <= tile.left + tile.width
        ? part
        : null
      decorate(i, part && i === part.copy ? Math.round(part.shift * 100) / 100 : 0, Math.round(emphasis[i] * 255) / 255)
      if (travel || moving[i] || changed(views[i], previous[i])) film.paint(contexts[i], i, tile, views[i], travel, light)
      moving[i] = !!travel
    }
    previous = views
  }

  const observer = new MutationObserver(records => {
    if (records.some(r => !root.contains(r.target))) dirty = true
  })
  let dirty = false

  /** `later`: a press is on its way, so the pictures stop now and are painted at rest in the next frame. */
  function finish (later = false) {
    if (!current) return
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    current = null
    observer.disconnect()
    delete deck.dataset.playing
    if (later) resting = requestAnimationFrame(rest)
    else rest()
  }

  let resting = 0
  function rest () {
    cancelAnimationFrame(resting)
    resting = 0
    if (gone || current) return
    if (!visible || !exposed()) for (let i = 0; i < 4; i++) decorate(i, 0, 1)
    else draw(film.pose(0))
  }

  function frame (now: number) {
    raf = 0
    if (!current) return
    if (dirty) {
      dirty = false
      if (overlayOpen()) return finish()
    }
    if (current.start === null) current.start = now
    const elapsed = now - current.start
    if (elapsed >= current.length) return finish()
    current.pose = film.pose(elapsed, current.solo)
    draw(current.pose)
    raf = requestAnimationFrame(frame)
  }

  function play (solo = -1) {
    if (!eligible()) return
    finish()
    shown = true
    current = { solo, start: null, length: film.duration(solo) }
    deck.dataset.playing = solo < 0 ? 'journey' : links[solo].dataset.card
    dirty = false
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-expanded'] })
    raf = requestAnimationFrame(frame)
  }

  let stood = false
  function offer () {
    if (shown || touched || !stood || !ready) return
    const now = facts()
    // Busy: not this visit. Not known yet: when it is, if the person has done nothing by then.
    if (now === 'busy') shown = true
    else if (now === 'idle') play()
  }

  function sync () {
    if (gone) return
    const blocked = reduced() || facts() !== 'idle'
    if (still !== blocked) {
      still = blocked
      root.toggleAttribute('data-still', blocked)
    }
    if (current && (blocked || !exposed() || overlayOpen())) return finish()
    if (light !== host.light()) {
      light = host.light()
      previous = []
    }
    measure()
    if (!current) draw(film.pose(0))
    else if (!previous.length && current.pose) draw(current.pose)
    offer()
  }

  const ended: Array<() => void> = []
  function on (target: EventTarget, type: string, listener: (event: any) => void, options?: AddEventListenerOptions) {
    target.addEventListener(type, listener, options)
    ended.push(() => target.removeEventListener(type, listener, options))
  }

  // Whatever the person does elsewhere on the page ends the pictures, and the journey is not started over them.
  const busyHand = (event: Event) => {
    touched = true
    if (!(event.target instanceof Node) || !deck.contains(event.target)) finish(true)
  }
  for (const type of ['pointerdown', 'wheel', 'touchstart']) on(document, type, busyHand, { capture: true, passive: true })
  on(document, 'keydown', (event: KeyboardEvent) => {
    touched = true
    keyboard = event.key === 'Tab'
    if (event.key !== 'Tab') finish(true)
  }, { capture: true })

  links.forEach((link, i) => {
    const leave = () => { if (current?.solo === i) finish() }
    on(link, 'pointerenter', (e: PointerEvent) => { if (e.pointerType !== 'touch') play(i) })
    on(link, 'pointerleave', (e: PointerEvent) => { if (e.pointerType !== 'touch') leave() })
    on(link, 'pointerdown', (e: PointerEvent) => {
      keyboard = false
      if (e.pointerType === 'touch') play(i)
    }, { passive: true })
    on(link, 'pointercancel', leave)
    on(link, 'focus', () => { if (keyboard) play(i) })
    on(link, 'blur', leave)
  })
  on(document, 'visibilitychange', sync)
  if (typeof reducedQuery?.addEventListener === 'function') on(reducedQuery, 'change', sync)

  const resize = new ResizeObserver(() => sync())
  resize.observe(deck)
  resize.observe(links[0])
  const seen = new IntersectionObserver(entries => {
    const last = entries[entries.length - 1]
    visible = last.isIntersecting && last.intersectionRatio > 0
    whole = visible && last.intersectionRatio >= 0.995
    if (!whole) finish()
    previous = []
    sync()
  }, { threshold: [0, 0.995, 1] })
  seen.observe(deck)

  Promise.all([image.decode(), document.fonts?.ready]).then(() => {
    if (gone) return
    ready = true
    sync()
    root.toggleAttribute('data-drawn', contexts.length === 4)
    return pageStill().then(() => {
      stood = true
      offer()
    })
  }).catch(() => {
    // Without its pictures the cards are the links they always were.
  })

  return {
    verdict: facts,
    sync,
    destroy () {
      finish()
      gone = true
      for (const end of ended) end()
      resize.disconnect()
      seen.disconnect()
      observer.disconnect()
    }
  }
}
