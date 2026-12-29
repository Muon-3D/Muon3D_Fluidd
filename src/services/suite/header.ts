// The suite header. Sites own sessions, navigation and their middle tools. All
// visible chrome, order, behaviour and focus management live here.
// One list, the same file in every repository: change it here first, then copy the release. An address of null isn't live yet.
import list from './muon-products.json' with { type: 'json' }
import menu from './staff-products.json' with { type: 'json' }
import type { Mode } from './theme'

export type Product = 'control' | 'account' | 'library' | 'discover' | 'design' | 'slicer' | 'admin' | 'fleet' | 'observability'
export type Destination = Exclude<Product, 'account'> | 'store' | 'app'
type Action = () => void
interface Command { label: string, action: Action | string, id?: string }
interface Person { expired?: boolean, initials?: string, plan?: string | null, name?: string | null, email?: string | null, picture?: string | null }

export interface HeaderOptions {
  product: Product
  /** Undefined until the session check finishes. Null is signed out. */
  person?: Person | null
  staff?: readonly string[]
  signIn?: Action
  signingIn?: boolean
  signOut?: () => void | Promise<unknown>
  settings?: string | Action | Command[]
  shortcuts?: Action | string[][]
  shortcutKey?: string
  /** Local routes or configured deployment origins, never values from the address bar. */
  links?: Partial<Record<Destination | 'account' | 'models' | 'printers', string>>
  routes?: Partial<Record<Destination, Action>>
  /** Re-read on activation, even when the menu has not re-rendered. */
  keep?: () => string
  /** Keep an open document when choosing the current product. */
  stay?: boolean
  newTab?: true | readonly Destination[]
  productNote?: string
  onProducts?: (open: boolean) => void
  theme?: Mode
  choose?: (mode: Mode) => void
  share?: { action: Action, waiting: number }
  /** The phone app listing can show a scan target on a computer. */
  scan?: (url: string) => void
}

const { library } = list
const STAFF = menu.map(p => p.id)

// Discovery only. A list supplied by a limited session is already filtered
// by its issuer. Unknown or revoked roles must not fall back to a stale role.
export function staffProducts (roles?: unknown, legacy?: unknown): string[] {
  if (roles == null) return legacy === 'admin' ? [...STAFF] : legacy === 'moderator' ? ['admin'] : []
  if (!Array.isArray(roles)) return []
  return menu.filter(p => p.roles.some(role => roles.includes(role))).map(p => p.id)
}

/** Untrusted entries in a limited session can only name recognised staff destinations. */
export function grantedProducts (value: unknown) {
  return Array.isArray(value) ? STAFF.filter(key => value.includes(key)) : []
}

export function productsFor (staff?: readonly string[]) {
  const granted = grantedProducts(staff)
  return list.products.filter(p => p.address && (!STAFF.includes(p.id) || granted.includes(p.id)))
}

const paths = {
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  share: 'M16 8h6m-3-3v6M7 12a4 4 0 1 0 0-8 4 4 0 1 0 0 8M1 21a6 6 0 0 1 12 0',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 5 2l-2 2v1m0 3h.01',
  keys: 'M2 5h20v14H2zM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8',
  settings: 'M4 6h10M18 6h2M4 12h2M10 12h10M4 18h8M16 18h4M16 4v4M8 10v4M14 16v4',
  out: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  down: 'm6 9 6 6 6-6',
  check: 'm5 12 4 4L19 6',
  external: 'M7 17 17 7M8 7h9v9'
}

function el<K extends keyof HTMLElementTagNameMap> (tag: K, cls = '', ...children: (Node | string)[]) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  node.append(...children)
  return node
}

function icon (d: string, name = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d', d)
  for (const [k, v] of Object.entries({ width: '20', height: '20', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.75', 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v)
  svg.dataset.icon = name
  svg.append(path)
  return svg
}

function button (id: string, cls = '', ...children: (Node | string)[]) {
  const b = el('button', cls, ...children)
  b.type = 'button'
  b.dataset.tid = id
  return b
}

function copy (name: string, description: string) {
  return el('span', 'mh-copy', el('b', 'suite-menu__name', name), ' ', el('small', 'suite-menu__description', description))
}

function row (id: string, label: string, href?: string) {
  const node = href ? el('a') : button(id)
  if (href) node.setAttribute('href', href)
  node.className = 'mh-row'
  node.tabIndex = -1
  node.dataset.tid = id
  node.setAttribute('role', 'menuitem')
  node.setAttribute('aria-label', label)
  node.draggable = false
  return node
}

function away (node: HTMLElement, label: string) {
  node.setAttribute('target', '_blank')
  node.setAttribute('rel', 'noopener')
  node.setAttribute('aria-label', label + ', opens in a new tab')
  node.append(icon(paths.external, 'external'))
}

// Recheck each link at activation. Never downgrade one already opening separately.
function protect (link: HTMLElement, label: string, o: HeaderOptions) {
  if (!link.hasAttribute('target') && o.keep?.()) away(link, label)
}

export function initials (name?: string | null, email?: string | null) {
  const source = (name || '').trim() || email?.split('@')[0] || ''
  return source.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() || '?'
}

// The account service accepts at most 96,000 base64 characters after the JPEG prefix.
export function inlinePicture (value: unknown) {
  return typeof value === 'string' && value.length <= 96023 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
    ? value
    : undefined
}

function face (p: Person) {
  const letters = p.initials || initials(p.name, p.email)
  const node = el('span', 'mh-face', letters)
  node.setAttribute('aria-hidden', 'true')
  const src = p.picture
  if (typeof src === 'string' && (/^(?:blob:|https:\/\/|\/[^/\\\s])/i.test(src) || inlinePicture(src))) {
    const image = el('img')
    image.alt = ''
    image.setAttribute('referrerpolicy', 'no-referrer')
    image.onerror = () => node.replaceChildren(letters)
    image.src = src
    node.replaceChildren(image)
  }
  return node
}

const choices: [Mode, string][] = [['light', 'Light'], ['dark', 'Dark'], ['auto', 'As the computer']]

export function themeRow (o: Pick<HeaderOptions, 'theme' | 'choose'>, inMenu = false) {
  const group = el('div', 'mh-choices')
  group.setAttribute('role', inMenu ? 'group' : 'radiogroup')
  group.setAttribute('aria-label', 'Theme')
  const line = el('div', 'mh-theme', el('span', '', 'Theme'), group)
  const id = inMenu ? 'menu-theme' : 'setting-theme'
  line.dataset.tid = id
  function set (mode: Mode) {
    buttons.forEach((b, i) => {
      const selected = choices[i]![0] === mode
      b.setAttribute('aria-checked', String(selected))
      b.tabIndex = selected ? 0 : -1
    })
  }
  const buttons = choices.map(([mode, label], index) => {
    const b = button(id + '-' + mode, '', mode === 'auto' ? 'Auto' : label)
    b.title = label
    b.setAttribute('role', inMenu ? 'menuitemradio' : 'radio')
    b.setAttribute('aria-label', label)
    b.onclick = () => {
      set(mode)
      b.focus()
      if (o.choose) o.choose(mode)
      else window.muonTheme?.set(mode)
    }
    b.onkeydown = e => {
      if (inMenu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) return
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
      if (!step) return
      e.preventDefault()
      const next = buttons[(index + step + choices.length) % choices.length]!
      next.click()
      next.focus()
    }
    group.append(b)
    return b
  })
  set(o.theme ?? window.muonTheme?.mode ?? 'auto')
  return { line, set }
}

// Beside the account: an address on another site opens in its own tab, as the menu's row does.
function libraryLink (o: HeaderOptions, press: Action) {
  const label = 'Your library'
  const link = el('a', 'mh-library', icon(library.icon))
  link.dataset.tid = 'header-my-library'
  link.href = library.address
  link.title = label
  link.setAttribute('aria-label', label)
  if (o.product === 'library') link.setAttribute('aria-current', 'page')
  function beside () {
    away(link, label)
    link.lastChild!.remove()
    link.rel = 'noopener noreferrer'
  }
  if (link.origin !== location.origin) beside()
  link.onclick = () => {
    if (!link.target && o.keep?.()) beside()
    press()
  }
  return link
}

type Close = (back?: boolean) => void

/** The middle of the same menu also fits a host that owns its opener and session controls. */
export function accountRows (host: HTMLElement, o: HeaderOptions, close: Close) {
  const { links, settings, shortcuts } = o
  let body = host
  function item (id: string, label: string, path: string, to: string | Action, description = '') {
    const link = typeof to === 'string'
    const caption = description ? label + ' ' + description : label
    const r = row(id, caption, link ? to : undefined)
    if (host.classList.contains('mh-rows')) r.tabIndex = 0
    r.append(icon(path), description ? copy(label, description) : el('span', '', label))
    if (link && to === location.pathname) r.setAttribute('aria-current', 'page')
    if (link && /^https?:/.test(to) && new URL(to).origin !== location.origin) away(r, caption)
    r.onclick = () => {
      if (!link) { close(); to() } else {
        protect(r, caption, o)
        setTimeout(() => close(false))
      }
    }
    body.append(r)
    return r
  }

  const control = list.products.find(p => p.id === 'control')!
  // Library owns its sign-in and continuation. Keep this destination fixed,
  // including for signed-out visitors and hosts with their own models route.
  const files = item('account-library', library.name, library.icon, library.address, library.description)
  files.setAttribute('rel', 'noopener noreferrer')
  if (o.person) {
    if (o.person.expired && o.signIn) item('account-reconnect', 'Sign in again', paths.user, () => o.signIn?.())
    item('account-profile', 'My account', paths.user, links?.account || 'https://accounts.muon3d.com/account')
    item('account-models', 'My models', library.icon, links?.models || library.address + 'library/all')
    item('account-printers', 'My printers', control.icon, links?.printers || control.address!)
    if (o.share) {
      const r = item('menu-share', 'Share printers', paths.share, () => o.share?.action())
      if (o.share.waiting) {
        const count = el('b', '', String(o.share.waiting))
        count.dataset.tid = 'menu-share-waiting'
        r.setAttribute('aria-label', 'Share printers, ' + o.share.waiting + ' waiting')
        r.append(count)
      }
    }
    host.append(el('hr'))
  }
  function fold (id: string, label: string, path: string) {
    const box = el('div', 'mh-details')
    const toggle = item(id, label, path, () => {})
    toggle.setAttribute('aria-expanded', 'false')
    toggle.append(icon(paths.down))
    toggle.onclick = () => {
      if (box.parentNode) box.remove()
      else toggle.after(box)
      toggle.setAttribute('aria-expanded', String(!!box.parentNode))
    }
    return box
  }
  const details = () => fold('account-settings', 'Settings', paths.settings)
  if (!o.person && Array.isArray(settings)) body = details()
  // A menu can supply an inner slot without repeating its own role.
  const theme = themeRow(o, true)
  body.append(theme.line)
  item('menu-help', 'Help centre', paths.help, 'https://muon3d.com/docs')
  if (typeof shortcuts === 'function') {
    const keys = item('account-keys', 'Keyboard shortcuts', paths.keys, () => { if (typeof o.shortcuts === 'function') o.shortcuts() })
    if (o.shortcutKey) keys.append(el('kbd', '', o.shortcutKey))
  } else {
    const box = fold('account-keys', 'Keyboard shortcuts', paths.keys)
    for (const [key, action] of [...(shortcuts || []), ['↑ ↓', 'Move between items'], ['Enter', 'Choose'], ['Escape', 'Close menu']]) {
      box.append(el('div', '', el('kbd', '', key!), action!))
    }
  }
  if (Array.isArray(settings)) {
    if (o.person) body = details()
    for (const [index, entry] of settings.entries()) {
      item(entry.id || 'setting', entry.label, paths.settings, typeof entry.action === 'string'
        ? entry.action
        : () => {
            const action = Array.isArray(o.settings) && o.settings[index]?.action
            if (typeof action === 'function') action()
          })
    }
  } else if (settings) item('account-settings', 'Settings', paths.settings, typeof settings === 'string' ? settings : () => { if (typeof o.settings === 'function') o.settings() })
  const off = window.muonTheme?.subscribe(theme.set)
  return { update: theme.set, destroy: () => off?.() }
}

let serial = 0
let hide: Close | undefined

/** A single lifecycle for both menus. No blanket overlay or document key trap. */
export function mountHeader (start: HTMLElement | null, end: HTMLElement | null, options: HeaderOptions) {
  const o = { ...options }
  if (o.person === null) delete o.staff
  let pending = false
  function mount (host: HTMLElement, products: boolean) {
    const id = 'mh-menu-' + ++serial
    let opener: HTMLButtonElement
    let panel: HTMLElement | undefined
    let off: Action | undefined
    let signature = ''
    host.classList.add('mh-slot', products ? 'suite-switcher' : 'mh-account')
    const items = () => Array.from(panel!.querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemradio"][tabindex="0"]')).filter(r => !r.closest('[hidden]'))

    function outside (event: Event) {
      if (!event.composedPath().includes(host)) close(false)
    }

    const blur = () => close(false)

    function close (back = true) {
      if (!panel) return
      off?.()
      panel.remove()
      panel = undefined
      if (products) o.onProducts?.(false)
      if (hide === close) hide = undefined
      opener.setAttribute('aria-expanded', 'false')
      opener.removeAttribute('aria-controls')
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('mousedown', outside, true)
      document.removeEventListener('focusin', outside)
      window.removeEventListener('resize', place)
      window.removeEventListener('blur', blur)
      if (back) opener.focus()
    }

    function place () {
      if (!panel) return
      const rect = host.getBoundingClientRect()
      const width = document.documentElement.clientWidth
      const left = products ? rect.left : rect.right - panel.offsetWidth
      panel.style.left = Math.max(8, Math.min(left, width - panel.offsetWidth - 8)) - rect.left + 'px'
    }

    function keys (e: KeyboardEvent) {
      if (e.altKey || e.metaKey || e.ctrlKey) return
      e.stopPropagation()
      if (e.defaultPrevented) return
      const all = items()
      const at = all.indexOf(document.activeElement as HTMLElement)
      let next = -1
      if (e.key === 'Tab' || e.key === 'Escape') {
        if (e.key === 'Escape') e.preventDefault()
        close()
        return
      }
      if (e.key === 'ArrowDown') next = (at + 1) % all.length
      else if (e.key === 'ArrowUp') next = (at + all.length - 1) % all.length
      else if (e.key === 'Home') next = 0
      else if (e.key === 'End') next = all.length - 1
      else if (e.key === ' ' && all[at]?.tagName === 'A') { e.preventDefault(); all[at]!.click() } else if (/^\p{L}$/u.test(e.key)) {
        for (let i = 1; i <= all.length; i++) {
          const k = (at + i) % all.length
          if (all[k]!.getAttribute('aria-label')?.toLowerCase().startsWith(e.key.toLowerCase())) { next = k; break }
        }
      }
      if (next >= 0) {
        e.preventDefault()
        all[next]?.focus()
      }
    }

    function drawProducts (menu: HTMLElement) {
      menu.append(el('div', 'mh-title', list.heading))
      const why = o.keep?.()
      if (why) {
        const note = el('p', 'mh-note', why)
        note.dataset.tid = 'suite-menu-note'
        menu.append(note)
      }
      let separated = false
      for (const p of productsFor(o.staff)) {
        if (!separated && STAFF.includes(p.id)) {
          menu.append(el('hr'))
          separated = true
        }
        const key = p.id as Destination
        const current = key === o.product
        const scan = key === 'app' && o.scan
        const href = o.links?.[key] || p.address!
        const link = !o.routes?.[key] && !scan
        const label = p.name + ' ' + p.description
        const r = row('suite-item-' + key, label, link ? href : undefined)
        r.append(el('span', 'suite-menu__tile', icon(p.icon)), copy(p.name, p.description))
        if (current) {
          r.setAttribute('aria-current', 'page')
          r.append(icon(paths.check))
        } else if (link && (o.newTab === true || o.newTab?.includes(key))) {
          away(r, p.name)
          r.setAttribute('rel', 'noopener noreferrer')
        } else if (why && link) away(r, label)
        if (scan) {
          let hover = false
          let pinned = false
          const show = () => scan(pinned || hover || document.activeElement === r ? href : '')
          r.onmouseenter = () => { hover = true; show() }
          r.onmouseleave = () => { hover = false; show() }
          r.onfocus = r.onblur = show
          r.onclick = () => { pinned = true; show() }
          off = () => scan('')
        } else {
          r.onclick = event => {
            if (current && o.stay && !event.ctrlKey && !event.metaKey) event.preventDefault()
            if (link && !(current && o.stay)) protect(r, label, o)
            const route = o.routes?.[key]
            close()
            route?.()
          }
        }
        menu.append(r)
      }
      if (o.productNote) menu.append(el('p', 'mh-note', o.productNote))
    }

    async function leave (b: HTMLElement) {
      if (pending) return
      pending = true
      const status = b.querySelector('span')!
      b.setAttribute('aria-disabled', 'true')
      status.textContent = 'Signing out…'
      panel?.querySelector('[role="alert"]')?.remove()
      try {
        await o.signOut?.()
        if (panel?.contains(b)) close()
      } catch {
        status.textContent = 'Sign out'
        b.removeAttribute('aria-disabled')
        if (panel?.contains(b)) {
          const error = el('p', 'mh-note', 'You are still signed in. Try again.')
          error.setAttribute('role', 'alert')
          panel.append(error)
        }
      } finally {
        pending = false
      }
    }

    function drawAccount (menu: HTMLElement) {
      const p = o.person
      if (p) {
        const name = el('b', '', p.name || p.email || 'Your account')
        name.dataset.tid = 'account-card-name'
        const card = el('div', 'mh-card', face(p), el('div', '', name, el('small', '', p.name ? p.email || '' : '')))
        if (p.plan?.trim()) name.parentElement!.append(el('small', '', p.plan))
        card.dataset.tid = 'account-card'
        menu.append(card)
      }
      off = accountRows(menu, p ? o : { product: o.product }, close).destroy
      if (p && o.signOut) {
        const out = row('account-sign-out', 'Sign out')
        out.append(icon(paths.out), el('span', '', 'Sign out'))
        out.onclick = () => { leave(out) }
        menu.append(el('hr'), out)
      }
    }

    function fill () {
      const menu = panel!
      off?.()
      off = undefined
      menu.replaceChildren()
      if (products) drawProducts(menu)
      else drawAccount(menu)
      place()
    }

    function open (index: number) {
      if (!panel) {
        hide?.(false)
        hide = close
        if (products) o.onProducts?.(true)
        panel = el('div', 'mh-menu' + (products ? ' suite-menu' : ''))
        panel.dataset.tid = products ? 'suite-menu' : 'account-menu'
        panel.id = id
        panel.setAttribute('role', 'menu')
        panel.setAttribute('aria-label', products ? 'Muon3D products' : 'Account')
        panel.onkeydown = keys
        host.append(panel)
        opener.setAttribute('aria-expanded', 'true')
        opener.setAttribute('aria-controls', id)
        fill()
        document.addEventListener('pointerdown', outside, true)
        document.addEventListener('mousedown', outside, true)
        document.addEventListener('focusin', outside)
        window.addEventListener('resize', place)
        window.addEventListener('blur', blur)
      }
      const all = items()
      all[(index + all.length) % all.length]?.focus()
    }

    function render () {
      const next = JSON.stringify(products ? [o.product, o.staff, o.links, o.productNote, o.newTab, Object.keys(o.routes || {}), !!o.scan, panel && o.keep?.()] : [o.product, o.person ?? String(o.person), !!o.signIn, o.signingIn, typeof o.settings, o.settings, typeof o.shortcuts, o.shortcuts, o.shortcutKey, !!o.signOut, o.links, o.share?.waiting])
      if (signature === next) return
      signature = next
      const focused = host.contains(document.activeElement)
      if (opener && host.contains(opener) && (products ? opener.dataset.product === o.product : o.person && opener.dataset.tid === 'account')) {
        if (!products) {
          const avatar = face(o.person!)
          avatar.dataset.tid = 'account-face'
          opener.replaceChildren(avatar)
        }
        if (!panel) return
        const index = items().indexOf(document.activeElement as HTMLElement)
        fill()
        const all = items()
        if (index >= 0) all[Math.min(index, all.length - 1)]?.focus()
        return
      }
      close(false)
      host.replaceChildren()
      if (products) {
        const name = o.product === 'library' ? library.name : list.products.find(p => p.id === o.product)?.name || 'Account'
        const lock = el('span', 'suite__lockup', el('span', 'suite__mark', 'MUON3D'), ' ', el('span', 'suite__rule'), el('span', 'suite__product', name))
        const arrow = icon(paths.down)
        arrow.classList.add('suite__chevron')
        opener = button('suite-selector', 'suite', lock, arrow)
        opener.dataset.product = o.product
        opener.setAttribute('aria-label', 'Muon3D ' + name + ': switch product')
      } else if (o.person) {
        const avatar = face(o.person)
        avatar.dataset.tid = 'account-face'
        opener = button('account', 'mh-open', avatar)
        opener.dataset.account = 'signed-in'
        opener.setAttribute('aria-label', 'Account')
      } else {
        if (o.person !== null) return
        if (o.signIn) {
          const sign = button('topbar-sign-in', 'mh-in', o.signingIn ? 'Signing in…' : 'Sign in')
          sign.dataset.signIn = ''
          sign.dataset.account = 'signed-out'
          sign.disabled = !!o.signingIn
          sign.onclick = () => o.signIn?.()
          host.append(sign)
        }
        opener = button('topbar-more', 'mh-open', icon(paths.down))
        opener.setAttribute('aria-label', 'Account menu')
      }
      opener.setAttribute('aria-haspopup', 'menu')
      opener.setAttribute('aria-expanded', 'false')
      opener.onclick = () => panel ? close() : open(0)
      opener.onkeydown = e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          if (!e.repeat) opener.click()
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          open(e.key === 'ArrowDown' ? 0 : -1)
        }
      }
      if (!products && o.person) host.append(libraryLink(o, () => close(false)))
      host.append(opener)
      if (focused) opener.focus()
    }
    render()
    const selected = () => panel ? Math.max(0, items().indexOf(document.activeElement as HTMLElement)) : undefined
    return { render, close, selected, open, destroy: () => { close(false); host.replaceChildren() } }
  }
  const left = start && mount(start, true)
  const right = end && mount(end, false)
  function update (next: Partial<HeaderOptions>) {
    Object.assign(o, next)
    if ('person' in next && !o.person) delete o.staff
    left?.render()
    right?.render()
  }
  return {
    update,
    // Keep callbacks bound to this object, but forget every omitted field.
    replace (next: HeaderOptions) {
      for (const key of Object.keys(o)) Reflect.deleteProperty(o, key)
      update(next)
    },
    productIndex: () => left?.selected(),
    openProducts: (index: number) => left?.open(index),
    close () { left?.close(false); right?.close(false) },
    destroy () { left?.destroy(); right?.destroy() }
  }
}
