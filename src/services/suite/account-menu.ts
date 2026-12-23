// The account button at the top right and its menu: the same file on every Muon3D site. Change it in Muon3D_Fluidd
// (src/services/suite/account-menu.ts) first, then copy it; each site's CI compares its copy.
// It draws itself in a shadow root, so a site's own styles do not reach it: only the colour tokens (--m3d-*) and the font
// do. A site whose tokens have other names sets --account-bg, --account-raised, --account-line, --account-text,
// --account-quiet, --account-accent and --account-link on the host element.

export interface AccountPerson {
  name?: string | null
  email?: string | null
  /** The address of a picture this site may show; without one, or when it does not load, the initials stand in. */
  picture?: string | null
}

/** A row that belongs to this site: a link (`href`) or an action (`select`). */
export interface AccountItem {
  id: string
  label: string
  /** The `d` of a 24 by 24 line icon. */
  icon: string
  href?: string
  newTab?: boolean
  select?: () => void
  /** The menu stays open after it, as for a switch. */
  stay?: boolean
  /** A number beside the label, and what a screen reader hears for it. */
  badge?: { text: string, label: string }
  /** The site's own element, unfolded under the row. */
  panel?: HTMLElement
}

export interface AccountMenuOptions {
  /** `undefined`: not known yet, nothing is drawn but the room is kept. `null`: signed out. */
  person: AccountPerson | null | undefined
  /** At most two, or the menu is no longer short. No other product: those are in the product menu. */
  items?: [] | [AccountItem] | [AccountItem, AccountItem]
  manage: { href: string, newTab?: boolean }
  /** The site's own picture across the top of the card. */
  banner?: HTMLElement
  /** Goes to the sign-in. Leave it out where this page cannot sign in: then there is no button. */
  signIn?: () => void
  signingIn?: boolean
  /** Ends this site's session. The menu says so if it fails. */
  signOut: () => void | Promise<unknown>
  /** The menu opened: the time to read what a row's number shows. */
  opened?: () => void
}

export interface AccountMenu {
  update: (next: Partial<AccountMenuOptions>) => void
  close: () => void
  destroy: () => void
}

const USER = 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0'
const OUT = 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9'
const AWAY = 'M7 17 17 7M8 7h9v9'
const FOLD = 'm6 9 6 6 6-6'

const STYLE = `
:host{--bg:var(--account-bg,var(--m3d-surface));--raised:var(--account-raised,var(--m3d-surface-2));--line:var(--account-line,var(--m3d-border));--text:var(--account-text,var(--m3d-text));--quiet:var(--account-quiet,var(--m3d-text-muted));--accent:var(--account-accent,var(--m3d-accent));--link:var(--account-link,var(--m3d-accent-text,var(--accent)));display:inline-flex;flex:none;align-items:center;justify-content:flex-end;min-width:40px;height:40px;color:var(--text);font-size:14px;line-height:20px;text-align:left}
*{box-sizing:border-box}
button,a{margin:0;border:0;background:none;color:inherit;font:inherit;letter-spacing:inherit;text-align:inherit;text-decoration:none;cursor:pointer}
[hidden]{display:none!important}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.open{display:grid;place-items:center;width:40px;height:40px;padding:0;border-radius:50%}
.open:hover{background:var(--raised)}
.open[aria-expanded=true]{box-shadow:inset 0 0 0 2px var(--accent)}
.face{display:grid;place-items:center;flex:none;width:32px;height:32px;overflow:hidden;border-radius:50%;background:color-mix(in srgb,var(--accent) 32%,var(--raised));color:var(--text);font-size:13px;font-weight:600;line-height:1}
.face img{width:100%;height:100%;object-fit:cover}
.in{height:32px;padding:0 14px;border-radius:999px;box-shadow:inset 0 0 0 1px var(--line);font-weight:600;white-space:nowrap}
.in:hover{background:var(--raised)}
.in[aria-disabled]{color:var(--quiet);cursor:default}
.panel{position:fixed;inset:auto;z-index:1000;width:320px;max-width:calc(100vw - 16px);max-height:calc(100vh - 72px);margin:0;padding:6px;overflow:hidden auto;border:1px solid var(--line);border-radius:14px;background:var(--bg);color:var(--text);box-shadow:0 8px 24px rgb(0 0 0/35%)}
.banner{height:64px;overflow:hidden;border-radius:10px 10px 0 0;background:var(--raised)}
.banner ::slotted(*){height:100%}
.who{display:flex;gap:12px;align-items:center;padding:12px 12px 4px;border-radius:10px 10px 0 0;background:var(--raised)}
.who .face{width:48px;height:48px;font-size:19px}
.banner+.who{align-items:flex-end;padding-top:0;border-radius:0}
.banner+.who .face{z-index:1;width:52px;height:52px;margin-top:-18px;box-shadow:0 0 0 3px var(--raised)}
.who div{display:grid;min-width:0}
.who b,.who span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.who b{font-weight:600}
.who div span{color:var(--quiet);font-size:13px}
.row{display:flex;gap:10px;align-items:center;width:100%;min-height:40px;padding:4px 10px;border-radius:8px}
.row:hover,.row:focus-visible{background:var(--raised)}
.row:focus-visible{outline-offset:-2px}
.row svg{flex:none;color:var(--quiet)}
.row span{flex:1;min-width:0;overflow-wrap:anywhere}
.row[aria-expanded=true]>svg:last-child{rotate:180deg}
.manage{min-height:36px;padding-left:72px;border-radius:0 0 10px 10px;background:var(--raised);color:var(--link);font-size:13px;font-weight:500}
.banner~div .manage{padding-left:76px}
.manage:hover span{text-decoration:underline}
hr{height:1px;margin:6px 0;border:0;background:var(--line)}
.badge{flex:none!important;min-width:22px;padding:0 7px;border-radius:999px;background:color-mix(in srgb,var(--m3d-warning,var(--accent)) 18%,transparent);font-size:12px;font-weight:600;text-align:center}
.wrong{margin:4px 10px 6px;font-size:13px}
@media (pointer:coarse){.row{min-height:44px}}
@media (forced-colors:active){.panel,.face,.in{border:1px solid}}
`

type Child = Node | string | null | undefined | false

function el<K extends keyof HTMLElementTagNameMap> (tag: K, attributes: Record<string, string | null | undefined | false> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) if (typeof value === 'string') node.setAttribute(name, value)
  node.append(...children.filter((child): child is Node | string => !!child))
  return node
}

function icon (d: string, size = 20): SVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', d)
  for (const [name, value] of Object.entries({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(name, String(value))
  svg.append(path)
  return svg
}

/** Up to two letters: of the name's first and last word, or the first of the mail address. Empty when neither is known. */
export function initialsOf (person: AccountPerson): string {
  const words = (person.name ?? '').trim().split(/\s+/u).filter(Boolean)
  const from = words.length > 1 ? [words[0]!, words[words.length - 1]!] : words.length ? words : [(person.email ?? '').trim()]
  return from.map((word) => word.match(/[\p{L}\p{N}]/u)?.[0] ?? '').join('').toLocaleUpperCase()
}

function face (person: AccountPerson, size: number): HTMLElement {
  const letters = initialsOf(person) || icon(USER, size)
  const node = el('span', { class: 'face', 'aria-hidden': 'true' }, letters)
  if (person.picture) {
    const image = el('img', { src: person.picture, alt: '', referrerpolicy: 'no-referrer' })
    image.addEventListener('error', () => node.replaceChildren(letters), { once: true })
    node.replaceChildren(image)
  }
  return node
}

/** Draws the button into `host`, an empty element at the right end of the site's header. */
export function mountAccountMenu (host: HTMLElement, options: AccountMenuOptions): AccountMenu {
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  if (typeof CSSStyleSheet !== 'undefined' && 'replaceSync' in CSSStyleSheet.prototype) {
    // Allowed by a style policy without inline styles.
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(STYLE)
    root.adoptedStyleSheets = [sheet]
  }
  let now = options
  let button: HTMLButtonElement | null = null
  let panel: HTMLElement | null = null
  let leaving = false
  // A site that gives the focus back to what had it knows only the host.
  host.focus = () => root.querySelector('button')?.focus()

  const rows = (): HTMLElement[] => {
    const all: HTMLElement[] = []
    for (const row of Array.from(panel?.querySelectorAll<HTMLElement>('.row') ?? [])) {
      all.push(row)
      const item = now.items?.find((each) => each.id === row.dataset.id)
      if (item?.panel && row.getAttribute('aria-expanded') === 'true') {
        all.push(...Array.from(item.panel.querySelectorAll<HTMLElement>('a[href],button:not([disabled]):not([tabindex="-1"]),[tabindex="0"]')))
      }
    }
    return all
  }
  const focused = (): Element | null => {
    const inside = root.activeElement
    return inside && inside !== host ? inside : document.activeElement
  }

  function place () {
    if (!button || !panel) return
    const at = button.getBoundingClientRect()
    const wide = document.documentElement.clientWidth
    panel.style.top = `${at.bottom + 8}px`
    panel.style.right = `${Math.max(8, Math.min(wide - at.right, wide - panel.offsetWidth - 8))}px`
  }

  function outside (event: Event) {
    const path = event.composedPath()
    if (!path.includes(host)) close(false)
  }

  function close (back = true) {
    if (!panel) return
    panel.remove()
    panel = null
    button?.setAttribute('aria-expanded', 'false')
    button?.removeAttribute('aria-controls')
    document.removeEventListener('pointerdown', outside, true)
    window.removeEventListener('resize', place)
    window.removeEventListener('scroll', place, true)
    if (back && button?.isConnected) button.focus()
  }

  async function leave (row: HTMLElement) {
    if (leaving) return
    leaving = true
    const label = row.querySelector('span')!
    label.textContent = 'Signing out…'
    row.setAttribute('aria-disabled', 'true')
    panel?.querySelector('.wrong')?.remove()
    try {
      await now.signOut()
      close(!!root.activeElement)
    } catch {
      label.textContent = 'Sign out'
      row.removeAttribute('aria-disabled')
      panel?.append(el('p', { class: 'wrong', role: 'alert' }, 'You are still signed in. Try again.'))
    } finally {
      leaving = false
    }
  }

  function rowOf (item: AccountItem, kind = ''): HTMLElement {
    const inside: Child[] = [
      kind === ' manage' ? null : icon(item.icon),
      el('span', {}, item.label),
      item.badge && el('span', { class: 'badge', 'aria-label': item.badge.label }, item.badge.text),
      item.newTab && icon(AWAY, 14),
      item.panel && icon(FOLD, 16)
    ]
    const shared = { class: `row${kind}`, role: 'menuitem', tabindex: '-1', 'data-id': item.id, 'data-tid': `account-${item.id}` }
    if (item.href) {
      const to = new URL(item.href, location.href)
      const here = to.origin === location.origin && to.pathname === location.pathname && to.hash === location.hash
      const link = el('a', { ...shared, href: item.href, 'aria-current': here && 'page', target: item.newTab && '_blank', rel: item.newTab && 'noopener', 'aria-label': item.newTab && `${item.label}, opens in a new tab` }, ...inside)
      link.addEventListener('click', () => {
        item.select?.()
        // After the browser has followed it: not every one follows a link that is gone by then.
        setTimeout(() => close(!!root.activeElement))
      })
      return link
    }
    const row = el('button', { ...shared, type: 'button', 'aria-expanded': item.panel && 'false' }, ...inside)
    row.addEventListener('click', () => {
      if (item.panel) {
        const open = row.getAttribute('aria-expanded') !== 'true'
        row.setAttribute('aria-expanded', String(open))
        row.nextElementSibling?.toggleAttribute('hidden', !open)
        return
      }
      if (!item.stay) close()
      item.select?.()
    })
    return row
  }

  function keys (event: KeyboardEvent) {
    const { key } = event
    // The page's own shortcuts are not meant while the menu is open.
    if (!event.altKey && !event.ctrlKey && !event.metaKey) event.stopPropagation()
    if (key === 'Escape' || key === 'Tab') {
      if (key === 'Escape') event.preventDefault()
      close()
      return
    }
    const all = rows()
    const at = all.indexOf(focused() as HTMLElement)
    let next = -1
    if (key === 'ArrowDown') next = (at + 1) % all.length
    else if (key === 'ArrowUp') next = (at + all.length - 1) % all.length
    else if (key === 'Home') next = 0
    else if (key === 'End') next = all.length - 1
    else if (key === ' ' && all[at]?.tagName === 'A') { event.preventDefault(); all[at]!.click(); return } else if (/^\p{L}$/u.test(key) && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const order = all.map((_, index) => (at + 1 + index) % all.length)
      next = order.find((index) => (all[index]!.querySelector('span')?.textContent ?? '').toLocaleLowerCase().startsWith(key.toLocaleLowerCase())) ?? -1
    }
    if (next < 0) return
    // A site's own control that uses the arrow keys itself has said so by then.
    if (event.defaultPrevented) return
    event.preventDefault()
    all[next]?.focus()
  }

  function fill (person: AccountPerson) {
    const items = now.items ?? []
    const name = person.name?.trim() || person.email || 'Your account'
    const out = rowOf({ id: 'sign-out', label: 'Sign out', icon: OUT, stay: true })
    out.addEventListener('click', () => { leave(out) })
    const list: Child[] = [rowOf({ id: 'manage', label: 'Manage account', icon: USER, ...now.manage }, ' manage')]
    if (items.length) list.push(el('hr', { role: 'separator' }))
    for (const item of items) {
      list.push(rowOf(item))
      if (item.panel) {
        item.panel.slot = item.id
        if (item.panel.parentNode !== host) host.append(item.panel)
        const folded = el('div', { role: 'group', 'aria-label': item.label }, el('slot', { name: item.id }))
        folded.hidden = true
        list.push(folded)
      }
    }
    list.push(el('hr', { role: 'separator' }), out)
    if (now.banner) {
      now.banner.slot = 'banner'
      if (now.banner.parentNode !== host) host.append(now.banner)
    }
    return [
      now.banner && el('div', { class: 'banner', 'aria-hidden': 'true' }, el('slot', { name: 'banner' })),
      el('div', { class: 'who', id: 'who' }, face(person, 26), el('div', {}, el('b', {}, name), name !== person.email && person.email ? el('span', {}, person.email) : null)),
      el('div', { role: 'menu', 'aria-label': 'Account', 'aria-describedby': 'who' }, ...list)
    ]
  }

  function open (last = false) {
    if (panel || !button || !now.person) return
    panel = el('div', { class: 'panel', id: 'panel', 'data-tid': 'account-menu' }, ...fill(now.person) as Node[])
    panel.addEventListener('keydown', keys)
    root.append(panel)
    button.setAttribute('aria-expanded', 'true')
    button.setAttribute('aria-controls', 'panel')
    // Above everything the site draws, and not cut off by its header.
    if (panel.showPopover) {
      panel.popover = 'manual'
      panel.showPopover()
    }
    place()
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    const all = rows()
    all[last ? all.length - 1 : 0]?.focus()
    now.opened?.()
  }

  function draw () {
    const { person } = now
    const wasOpen = !!panel
    const hadFocus = !!root.activeElement
    if (!person) close(false)
    if (person) {
      const name = person.name?.trim() || person.email || ''
      if (!button) {
        button = el('button', { class: 'open', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-tid': 'account' })
        button.addEventListener('click', () => { if (panel) close(); else open() })
        button.addEventListener('keydown', (event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); event.stopPropagation(); open(event.key === 'ArrowUp') }
        })
      }
      button.setAttribute('aria-label', name ? `Account: ${name}` : 'Account')
      button.replaceChildren(face(person, 18))
      if (button.parentNode !== root) root.replaceChildren(...styled(), button)
      if (wasOpen && panel && !leaving) {
        // The person's details arrived while the menu was open: it stays open, with the same row focused.
        const at = root.activeElement as HTMLElement | null
        const unfolded = Array.from(panel.querySelectorAll<HTMLElement>('.row[aria-expanded=true]')).map((row) => row.dataset.id)
        panel.replaceChildren(...fill(person) as Node[])
        for (const row of rows()) if (unfolded.includes(row.dataset.id)) row.click()
        if (at) (rows().find((row) => row.dataset.id === at.dataset.id) ?? rows()[0])?.focus()
      }
      return
    }
    button = null
    if (person === undefined || !now.signIn) { root.replaceChildren(...styled()); return }
    const enter = el('button', { class: 'in', type: 'button', 'aria-disabled': now.signingIn && 'true', 'data-tid': 'account-sign-in' }, now.signingIn ? 'Signing in…' : 'Sign in')
    enter.addEventListener('click', () => { if (!now.signingIn) now.signIn?.() })
    root.replaceChildren(...styled(), enter)
    if (hadFocus) enter.focus()
  }

  /** For a browser without constructed style sheets. */
  function styled (): Node[] {
    return root.adoptedStyleSheets?.length ? [] : [el('style', {}, STYLE)]
  }

  draw()
  return {
    update (next) { now = { ...now, ...next }; draw() },
    close: () => close(false),
    destroy () { close(false); root.replaceChildren() }
  }
}
