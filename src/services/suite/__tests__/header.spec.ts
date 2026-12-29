import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { initialsOf as controlInitial } from '../../account/model'
import { initialsOf as accountInitial } from '../../../accounts/services/account-models'
import { accountRows, initials, inlinePicture, mountHeader, staffProducts, themeRow, type HeaderOptions, type Product } from '../header'

const sites: Product[] = ['control', 'account', 'library', 'design', 'slicer', 'fleet', 'admin', 'observability']
const publicRows = ['control', 'discover', 'design', 'slicer', 'app', 'store']
const offered = ['fleet', 'admin', 'observability']
const person = { name: 'Demo 3D', email: '', picture: 'blob:photo' }
const by = (id: string) => document.querySelector<HTMLElement>(`[data-tid="${id}"]`)!
const rows = () => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'), el => el.dataset.tid)
const press = (key: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
const dispose: Array<() => void> = []
const draw = (overrides: Partial<HeaderOptions> = {}) => {
  const start = document.createElement('div')
  const end = document.createElement('div')
  document.body.append(start, end)
  const options: HeaderOptions = { product: 'library', person, settings: '/settings', signOut: vi.fn(), ...overrides }
  const header = mountHeader(start, end, options)
  dispose.push(header.destroy)
  return { header, options }
}

afterEach(() => {
  dispose.splice(0).forEach(fn => fn())
  document.body.replaceChildren()
  delete window.muonTheme
})

describe('one header', () => {
  it.each(sites)('offers the same ordered destinations, theme and actions in %s', product => {
    draw({ product })
    const title = by('suite-selector')
    expect(title.textContent?.toLowerCase()).toBe(`muon3d ${product}`)
    title.click()
    expect(rows()).toEqual(publicRows.map(id => 'suite-item-' + id))
    expect(by('suite-item-account')).toBeNull()
    for (const id of publicRows) {
      const row = by('suite-item-' + id)
      expect(row.querySelector('.suite-menu__tile svg')).not.toBeNull()
      expect(row.getAttribute('aria-current')).toBe(product === id ? 'page' : null)
    }
    by('account').click()
    expect(by('suite-menu')).toBeNull()
    expect(by('account-card-name').textContent).toBe('Demo 3D')
    expect(rows()).toEqual(['account-library', 'account-profile', 'account-models', 'account-printers', 'menu-help', 'account-keys', 'account-settings', 'account-sign-out'])
    expect(by('account-profile').textContent).toBe('My account')
    expect(by('account-profile').getAttribute('href')).toBe('https://accounts.muon3d.com/account')
    expect(by('account-models').textContent).toBe('My models')
    expect(by('account-models').getAttribute('href')).toBe('https://library.muon3d.com/library/all')
    expect(by('account-printers').textContent).toBe('My printers')
    expect(by('account-printers').getAttribute('href')).toBe('https://control.muon3d.com/')
    expect(by('menu-help').getAttribute('href')).toBe('https://muon3d.com/docs')
    expect(by('account-settings').getAttribute('href')).toBe('/settings')
    expect(Array.from(document.querySelectorAll('[role="menuitemradio"]'), item => item.getAttribute('aria-label'))).toEqual(['Light', 'Dark', 'As the computer'])
    expect(by('account-printers').compareDocumentPosition(by('menu-theme')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(by('menu-theme').compareDocumentPosition(by('menu-help')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('filters wrong roles and restricted product lists, including session changes under an open menu', () => {
    expect(staffProducts(['unknown'])).toEqual([])
    expect(staffProducts(['staff'])).toEqual(offered)
    expect(staffProducts(['custodian'])).toEqual(offered)
    expect(staffProducts(['observer'])).toEqual(['admin', 'observability'])
    expect(staffProducts(['moderator'])).toEqual(['admin'])
    expect(staffProducts(null, 'admin')).toEqual(offered)
    expect(staffProducts([], 'admin')).toEqual([])
    expect(staffProducts('admin', 'admin')).toEqual([])
    const { header } = draw({ staff: [...offered, 'admin', 'bad'] })
    by('suite-selector').click()
    expect(rows()).toEqual([...publicRows, ...offered].map(id => 'suite-item-' + id))
    expect(by('suite-item-observability').getAttribute('href')).toBe('https://observe.muon3d.com/')
    press('End')
    header.update({ staff: [] })
    expect(rows()).toEqual(publicRows.map(id => 'suite-item-' + id))
    expect(document.activeElement).toBe(by('suite-item-store'))
    header.update({ staff: 'admin' as unknown as string[] })
    expect(by('suite-item-admin')).toBeNull()
  })

  it('does not reuse omitted privileges, links, settings or commands across complete session snapshots', () => {
    const { header } = draw({
      staff: offered, links: { account: '/prior' }, routes: { control: vi.fn() }
    })
    by('suite-selector').click()
    expect(by('suite-item-control').tagName).toBe('BUTTON')
    expect(by('suite-item-admin')).not.toBeNull()
    header.replace({ product: 'library', person: { name: 'Current' } })
    expect(by('suite-item-admin')).toBeNull()
    expect(by('suite-item-control').tagName).toBe('A')
    by('account').click()
    expect(by('account-card-name').textContent).toBe('Current')
    expect(by('account-profile').getAttribute('href')).toBe('https://accounts.muon3d.com/account')
    expect(by('account-settings')).toBeNull()
    expect(by('account-sign-out')).toBeNull()
    header.replace({ product: 'library' })
    expect(by('account')).toBeNull()
  })

  it('revokes staff destinations when a session ends before its role list refreshes', () => {
    const { header } = draw({ staff: offered })
    by('suite-selector').click()
    header.update({ person: null })
    expect(rows()).toEqual(publicRows.map(id => 'suite-item-' + id))
    header.update({ person })
    expect(rows()).toEqual(publicRows.map(id => 'suite-item-' + id))
  })

  it('lets the middle tools shrink first only in a full site bar', () => {
    const style = document.createElement('style')
    style.textContent = readFileSync('public/img/muon/v1/header.css', 'utf8')
    document.head.append(style)
    dispose.push(() => style.remove())
    draw()
    const slot = by('suite-selector').parentElement!
    const bar = document.createElement('header')
    const tools = document.createElement('div')
    tools.className = 'mh-tools'
    document.body.append(bar)
    bar.append(slot, tools)
    expect(getComputedStyle(slot).flexShrink).toBe('1')
    bar.dataset.muonBar = 'fleet'
    expect(getComputedStyle(slot).flexShrink).toBe('0')
  })

  it('keeps the avatar and theme controls independent of site button rules', () => {
    const style = document.createElement('style')
    style.textContent = 'button { min-height:44px; display:inline-flex; padding:10px 20px }\n' +
      readFileSync('public/img/muon/v1/header.css', 'utf8')
    document.head.append(style)
    dispose.push(() => style.remove())
    draw()
    const avatar = getComputedStyle(by('account'))
    expect(avatar.minHeight).toBe('0px')
    expect(avatar.height).toBe('40px')
    expect(avatar.justifyContent).toBe('center')
    by('account').click()
    expect(getComputedStyle(by('menu-theme-auto')).display).toBe('block')
    expect(getComputedStyle(by('menu-theme-auto')).minHeight).toBe('30px')
  })

  it('uses the same account portrait, banner space and row measurements as Control', () => {
    const style = document.createElement('style')
    style.textContent = readFileSync('public/img/muon/v1/header.css', 'utf8')
    document.head.append(style)
    dispose.push(() => style.remove())
    draw()
    by('account').click()
    const card = by('account-card')
    const portrait = getComputedStyle(card.querySelector('.mh-face')!)
    expect([portrait.width, portrait.height, portrait.fontSize]).toEqual(['52px', '52px', '19px'])
    expect(getComputedStyle(card).padding).toBe('46px 12px 10px')
    expect(getComputedStyle(card).minHeight).toBe('121px')
    expect(getComputedStyle(card).borderRadius).toBe('14px')
    expect(getComputedStyle(by('account-card-name')).lineHeight).toBe('18px')
    expect(getComputedStyle(by('account-profile')).minHeight).toBe('32px')
    expect(style.textContent).toMatch(/repeating-radial-gradient[^;]+100% 64px/)
  })

  it('outweighs a later shell focus rule for both links and buttons', () => {
    // Fleet sets an outward ring on .ss-shell :is(button,a,input):focus-visible.
    // A menu is scrollable and clips an outward ring on the very first row.
    const rules = readFileSync('public/img/muon/v1/header.css', 'utf8').split('}')
    const focus = rules.find(rule => rule.includes('outline-offset:-2px'))!
    expect(focus).toContain(':is(button[type=button],a[href]):focus-visible')
    expect(focus).toContain('var(--mh-accent)')
  })

  it('keeps the shared highlight even when a host underlines hovered links', () => {
    const rules = readFileSync('public/img/muon/v1/header.css', 'utf8').split('}')
    const hover = rules.find(rule => rule.includes(':hover') && rule.includes('background:var(--mh-fill)'))!
    expect(hover).toContain('text-decoration:none')
  })

  it('keeps the current session actions, restores focus and handles the full keyboard path', () => {
    const { header } = draw()
    const newest = vi.fn()
    by('account').focus()
    press('ArrowUp')
    expect(document.activeElement).toBe(by('account-sign-out'))
    press('Home')
    expect(document.activeElement).toBe(by('account-library'))
    press('ArrowDown')
    expect(document.activeElement).toBe(by('account-profile'))
    press('ArrowDown')
    expect(document.activeElement).toBe(by('account-models'))
    press('k')
    expect(document.activeElement).toBe(by('account-keys'))
    header.update({ shortcuts: newest })
    by('account-keys').click()
    expect(newest).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(by('account'))
    by('suite-selector').click()
    press('End')
    expect(document.activeElement).toBe(by('suite-item-store'))
    press('ArrowDown')
    expect(document.activeElement).toBe(by('suite-item-control'))
    press('Escape')
    expect(document.activeElement).toBe(by('suite-selector'))
    by('account').click()
    press('Tab')
    expect(by('account').getAttribute('aria-expanded')).toBe('false')
    by('account').click()
    const outside = new MouseEvent('pointerdown', { bubbles: true, cancelable: true })
    document.body.dispatchEvent(outside)
    expect(outside.defaultPrevented).toBe(false)
    expect(by('account').getAttribute('aria-expanded')).toBe('false')
    header.destroy()
    expect(document.querySelector('button')).toBeNull()
  })

  it('uses one tab stop for theme, stays open and reacts to cross-site changes', () => {
    let changed!: (mode: string) => void
    const off = vi.fn()
    window.muonTheme = {
      mode: 'dark',
      resolved: 'dark',
      chosen: true,
      set: vi.fn(),
      subscribe: fn => { changed = mode => fn(mode as 'auto', 'dark'); return off }
    }
    draw()
    by('account').click()
    expect(by('menu-theme-dark').tabIndex).toBe(0)
    by('menu-theme-dark').focus()
    press('ArrowRight')
    expect(window.muonTheme.set).toHaveBeenCalledWith('auto')
    expect(document.activeElement).toBe(by('menu-theme-auto'))
    changed('light')
    expect(by('menu-theme-light').getAttribute('aria-checked')).toBe('true')
    expect(by('menu-theme-dark').tabIndex).toBe(-1)
    expect(by('account').getAttribute('aria-expanded')).toBe('true')
    press('Escape')
    expect(off).toHaveBeenCalledOnce()
  })

  it('keeps unsent work even if it started after the menu opened', () => {
    let why = ''
    draw({ keep: () => why })
    by('suite-selector').click()
    const link = by('suite-item-design')
    expect(link.getAttribute('target')).toBeNull()
    why = 'Keep this window open.'
    link.addEventListener('click', event => event.preventDefault())
    link.click()
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener')
  })

  it('protects same-origin account destinations when work starts after the menu opens', () => {
    let why = ''
    draw({ product: 'control', links: { printers: location.origin + '/' }, keep: () => why })
    by('account').click()
    const link = by('account-printers')
    expect(link.getAttribute('target')).toBeNull()
    why = 'Keep this window open.'
    link.addEventListener('click', event => event.preventDefault())
    link.click()
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener')
    expect(link.getAttribute('aria-label')).toBe('My printers, opens in a new tab')
    expect(link.querySelectorAll('svg[data-icon=external]')).toHaveLength(1)
  })

  it('separates a pending check, sign-in and a person, then drops the old details', () => {
    const signIn = vi.fn()
    const { header } = draw({ person: undefined, signIn })
    expect(by('account')).toBeNull()
    expect(by('topbar-sign-in')).toBeNull()
    header.update({ person: null })
    by('topbar-sign-in').click()
    expect(signIn).toHaveBeenCalledOnce()
    header.update({ signingIn: true })
    by('topbar-sign-in').click()
    expect(signIn).toHaveBeenCalledOnce()
    header.update({ person })
    const face = by('account-face')
    expect(face.querySelector('img')?.getAttribute('referrerpolicy')).toBe('no-referrer')
    face.querySelector('img')!.dispatchEvent(new Event('error'))
    expect(face.textContent).toBe('D')
    by('account').click()
    header.update({ person: null, signingIn: false })
    expect(document.body.textContent).not.toContain(person.name)
    expect(by('account-card')).toBeNull()
    expect(by('topbar-sign-in')).not.toBeNull()
  })

  it('never treats the name as markup, uses a safe photo source, and shows a useful settings and shortcut panel', () => {
    draw({ person: { name: '<img onerror=1>', picture: 'javascript:bad' }, settings: [{ label: 'Collapse rail', action: vi.fn() }] })
    by('account').click()
    expect(document.querySelector('img')).toBeNull()
    expect(by('account-card-name').textContent).toBe('<img onerror=1>')
    expect(document.body.textContent).not.toContain('Escape')
    expect(document.body.textContent).not.toContain('Collapse rail')
    by('account-keys').click()
    expect(by('account-keys').getAttribute('aria-expanded')).toBe('true')
    expect(document.body.textContent).toContain('Escape')
    by('account-settings').click()
    expect(by('account-settings').getAttribute('aria-expanded')).toBe('true')
    expect(document.body.textContent).toContain('Collapse rail')
  })

  it('does not sign out twice and offers a retry on rejection without showing the error text', async () => {
    const signOut = vi.fn().mockRejectedValueOnce(new Error('private')).mockResolvedValueOnce(true)
    draw({ signOut })
    by('account').click()
    by('account-sign-out').click()
    by('account-sign-out').click()
    expect(signOut).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toContain('Try again'))
    expect(document.body.textContent).not.toContain('private')
    by('account-sign-out').click()
    expect(signOut).toHaveBeenCalledTimes(2)
    await vi.waitFor(() => expect(by('account').getAttribute('aria-expanded')).toBe('false'))
  })
})

it('honours the staff host policy, keeps an explicitly granted current row and shows advice only in the selector', () => {
  const { header } = draw({
    product: 'admin',
    staff: ['admin', 'observability'],
    newTab: ['observability'],
    productNote: 'Demo notice',
    routes: { admin: vi.fn() }
  })
  by('suite-selector').click()
  expect(by('suite-menu').textContent).toContain('Demo notice')
  expect(by('suite-item-admin').getAttribute('aria-current')).toBe('page')
  expect(by('suite-item-admin').getAttribute('href')).toBeNull()
  expect(by('suite-item-control').getAttribute('target')).toBeNull()
  expect(by('suite-item-observability').getAttribute('rel')).toBe('noopener noreferrer')
  expect(by('suite-item-observability').getAttribute('target')).toBe('_blank')
  header.update({ productNote: '', newTab: true })
  expect(by('suite-menu').textContent).not.toContain('Demo notice')
  expect(by('suite-item-control').getAttribute('target')).toBe('_blank')
  by('account').click()
  expect(by('account-menu').textContent).not.toContain('Demo notice')
})

it('retains the same focused button when a local setting changes the menu', () => {
  const { header } = draw()
  const opener = by('account')
  opener.click()
  press('Escape')
  header.update({ settings: [{ label: 'Navigation', action: vi.fn() }] })
  expect(document.activeElement).toBe(opener)
  header.update({ person: undefined })
  expect(by('account')).toBeNull()
  header.update({ person })
  expect(by('account')).not.toBeNull()
})

it('keeps product links behind Settings and removes them when permission changes', () => {
  const { header } = draw({
    person: { initials: 'AB', plan: 'Studio' },
    settings: [{ id: 'local', label: 'Workspace', action: '/settings' }]
  })
  expect(by('account').textContent).toBe('AB')
  by('account').click()
  expect(by('account-card').textContent).toContain('Studio')
  expect(by('local')).toBeNull()
  by('account-settings').click()
  expect(by('local').getAttribute('href')).toBe('/settings')
  header.update({ settings: '/settings' })
  expect(by('local')).toBeNull()
  expect(by('account-settings').getAttribute('href')).toBe('/settings')
})

it('uses menu radio items and lets up and down leave the theme row', () => {
  draw({ theme: 'dark' })
  by('account').click()
  by('account-printers').focus()
  press('ArrowDown')
  expect(document.activeElement).toBe(by('menu-theme-dark'))
  press('ArrowDown')
  expect(document.activeElement).toBe(by('menu-help'))
  press('ArrowUp')
  expect(document.activeElement).toBe(by('menu-theme-dark'))
  press('ArrowUp')
  expect(document.activeElement).toBe(by('account-printers'))
  expect(by('menu-theme-dark').getAttribute('role')).toBe('menuitemradio')
})

it('keeps the current document on an ordinary press when requested and closes on frame focus', () => {
  draw({ product: 'design', stay: true, keep: () => 'Uploading' })
  by('suite-selector').click()
  const here = by('suite-item-design')
  expect(here.getAttribute('href')).toBe('https://design.muon3d.com/')
  const activate = new MouseEvent('click', { bubbles: true, cancelable: true })
  let cancelled = false
  here.addEventListener('click', event => { cancelled = event.defaultPrevented; event.preventDefault() })
  here.dispatchEvent(activate)
  expect(cancelled).toBe(true)
  expect(here.getAttribute('target')).toBeNull()
  by('account').click()
  window.dispatchEvent(new Event('blur'))
  expect(by('account-menu')).toBeNull()
})

it('can reconnect an expired session without losing the sign-out action', () => {
  const signIn = vi.fn()
  const { header } = draw({ signIn })
  by('account').click()
  expect(by('account-reconnect')).toBeNull()
  header.update({ person: { ...person, expired: true } })
  expect(by('account-sign-out')).not.toBeNull()
  expect(by('account-reconnect').textContent).toBe('Sign in again')
  by('account-reconnect').click()
  expect(signIn).toHaveBeenCalledOnce()
  expect(by('account-menu')).toBeNull()
})

it('keeps a configured cross-origin development account page separate too', () => {
  draw({ links: { account: 'http://localhost:8000/account' } })
  by('account').click()
  expect(by('account-profile').getAttribute('target')).toBe('_blank')
  expect(by('account-profile').getAttribute('rel')).toBe('noopener')
})

it('exposes just the account state on the button and uses the same fallback in every host', () => {
  const { header } = draw({ signIn: vi.fn() })
  expect(initials('Demo 3D')).toBe('D')
  expect(initials(null)).toBe('?')
  expect(by('account').dataset.account).toBe('signed-in')
  header.update({ person: null })
  expect(by('topbar-sign-in').dataset.account).toBe('signed-out')
})

it.each([
  ['a different data format', 'data:image/svg+xml;base64,PHN2Zy8+'],
  ['an empty payload', 'data:image/jpeg;base64,'],
  ['invalid base64', 'data:image/jpeg;base64,/9j("'],
  ['an oversized upload', 'data:image/jpeg;base64,' + '/9j/'.repeat(24001)],
  ['a protocol-relative path', '//example.invalid'],
  ['a path with a leading backslash', '/\\example.invalid'],
  ['an embedded tab', '/\t/example.invalid']
])('substitutes initials for %s', (_, picture) => {
  draw({ person: { ...person, picture } })
  expect(by('account-face').querySelector('img')).toBeNull()
  expect(by('account-face').textContent).toBe('D')
})

it('uses menu roles in nested account slots and ordinary radio roles in a settings panel', () => {
  const menu = document.createElement('div')
  menu.setAttribute('role', 'menu')
  const slot = document.createElement('div')
  slot.className = 'mh-rows'
  menu.append(slot)
  document.body.append(menu)
  const rows = accountRows(slot, { product: 'control', person, theme: 'dark' }, vi.fn())
  dispose.push(rows.destroy)
  expect(slot.querySelectorAll('[role="group"] [role="menuitemradio"]')).toHaveLength(3)
  expect(slot.querySelector('[role="radiogroup"]')).toBeNull()
  const choose = vi.fn()
  const settings = themeRow({ theme: 'dark', choose })
  document.body.append(settings.line)
  for (const suffix of ['', '-dark', '-light', '-auto']) {
    expect(document.querySelectorAll('[data-tid="menu-theme' + suffix + '"]')).toHaveLength(1)
    expect(settings.line.contains(by('setting-theme' + suffix))).toBe(true)
  }
  const selected = settings.line.querySelector<HTMLButtonElement>('[role="radiogroup"] [role="radio"][aria-checked=true]')!
  expect(selected.textContent).toBe('Dark')
  selected.focus()
  press('ArrowDown')
  expect(choose).toHaveBeenCalledWith('auto')
})

it('delegates the Control toolbar and Accounts profile fallback to the same function', () => {
  expect(controlInitial).toBe(initials)
  expect(accountInitial).toBe(initials)
  expect(initials('   ', 'demo')).toBe('D')
  expect(initials('...42')).toBe('4')
  expect(initials('_é')).toBe('É')
  expect(initials(null, '@invalid')).toBe('?')
})

it.each(sites)('uses the same one initial on the button and card in %s', product => {
  const { header } = draw({ product, person: { name: 'Demo 3D' } })
  expect(by('account-face').textContent).toBe('D')
  by('account').click()
  expect(by('account-card').querySelector('.mh-face')!.textContent).toBe('D')
  header.update({ person: { name: ' ', email: 'example' } })
  expect(by('account-face').textContent).toBe('E')
  expect(by('account-card').querySelector('.mh-face')!.textContent).toBe('E')
})

it('limits inline pictures to the existing JPEG budget and rejects external and non-text replies', () => {
  const full = 'data:image/jpeg;base64,' + '/9j/'.repeat(24000)
  expect(inlinePicture(full)).toBe(full)
  for (const other of [null, {}, ['data:image/jpeg;base64,/9j/'], full + 'AAAA',
    'data:image/svg+xml;base64,AAAA', 'data:image/jpeg;base64,', 'https://example.invalid/image', '/relative', 'blob:other']) {
    expect(inlinePicture(other)).toBeUndefined()
  }
})

it.each([person, null])('keeps Discover public and Library first in the account menu for %j', who => {
  draw({ product: 'control', person: who, signIn: vi.fn() })
  by('suite-selector').click()
  expect(by('suite-item-library')).toBeNull()
  expect(by('suite-item-discover').getAttribute('href')).toBe('https://library.muon3d.com/discover')
  expect(by('suite-item-discover').textContent).toBe('Discover Models to print')
  expect(by('suite-item-app').getAttribute('href')).toBe('https://muon3d.com/app')
  by(who ? 'account' : 'topbar-more').click()
  const row = by('account-library')
  expect(document.activeElement).toBe(row)
  expect(row.textContent).toBe('Library Your files and projects')
  expect(row.getAttribute('href')).toBe('https://library.muon3d.com/')
  expect(row.getAttribute('rel')).toBe('noopener noreferrer')
  expect(row.getAttribute('target')).toBe('_blank')
  if (who) expect(row.previousElementSibling).toBe(by('account-card'))
  else expect(by('account-profile')).toBeNull()
})

it('keeps signed-in commands out of a guest menu after sign-out', () => {
  const { header } = draw({ shortcuts: vi.fn() })
  header.update({ person: null })
  by('topbar-more').click()
  expect(by('account-library')).toBeTruthy()
  expect(by('account-settings')).toBeNull()
  expect(by('account-sign-out')).toBeNull()
  expect(by('account-printers')).toBeNull()
  press('Escape')
  expect(document.activeElement).toBe(by('topbar-more'))
})

it.each(sites)('puts an ordinary link to your library directly left of the account circle in %s', product => {
  draw({ product })
  const link = by('header-my-library') as HTMLAnchorElement
  expect(link.tagName).toBe('A')
  expect(link.getAttribute('href')).toBe('https://library.muon3d.com/')
  expect(link.getAttribute('aria-label')).toMatch(/^Your library/)
  expect(link.title).toBe('Your library')
  expect(link.tabIndex).toBe(0)
  expect(link.nextElementSibling).toBe(by('account'))
  expect(link.querySelector('svg')).not.toBeNull()
  expect(link.getAttribute('aria-current')).toBe(product === 'library' ? 'page' : null)
  expect(link.getAttribute('target')).toBe('_blank')
  expect(link.getAttribute('rel')).toBe('noopener noreferrer')
  by('account').click()
  expect(by('account-library')).not.toBeNull()
  link.addEventListener('click', event => event.preventDefault())
  link.click()
  expect(by('account-menu')).toBeNull()
})

it('holds the library place until the session is known, and leaves no gap when signed out', () => {
  const css = readFileSync('public/img/muon/v1/header.css', 'utf8')
  // Nothing drawn yet: the empty slot alone holds both places, 40 + the bar's gap + 40.
  expect(css).toContain('.mh-account:empty { min-width:92px }')
  expect(css).toContain('.mh-account:empty { min-width:84px }')
  const { header } = draw({ person: undefined, signIn: vi.fn() })
  const slot = document.querySelector('.mh-account')!
  expect(slot.matches(':empty')).toBe(true)
  header.update({ person })
  expect(Array.from(slot.children, child => child.className)).toEqual(['mh-library', 'mh-open'])
  header.update({ person: null })
  expect(by('header-my-library')).toBeNull()
  expect(slot.matches(':empty')).toBe(false)
  header.update({ person })
  expect(by('header-my-library').nextElementSibling).toBe(by('account'))
})

it('leaves the library link to the account menu on a phone too narrow for it', () => {
  expect(readFileSync('public/img/muon/v1/header.css', 'utf8')).toContain('@media (max-width:389px) { .mh-account .mh-library { display:none }')
})
