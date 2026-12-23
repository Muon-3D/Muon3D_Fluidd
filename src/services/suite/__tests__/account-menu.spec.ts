import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initialsOf, mountAccountMenu, type AccountMenuOptions } from '../account-menu'

let host: HTMLElement
let menu: ReturnType<typeof mountAccountMenu>
const signOut = vi.fn<() => Promise<void>>()

const root = () => host.shadowRoot!
const button = () => root().querySelector('button')!
const rows = () => Array.from(root().querySelectorAll<HTMLElement>('[role=menuitem]'))
const labels = () => rows().map(row => row.textContent)
const press = (key: string, on: Element = root().activeElement ?? button()) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true })
  on.dispatchEvent(event)
  return event
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

function draw (options: Partial<AccountMenuOptions> = {}) {
  menu = mountAccountMenu(host, { person: { name: 'Sam Sample', email: 'sam@example.test' }, manage: { href: 'https://accounts.example.test/account', newTab: true }, signOut, ...options })
}

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
  signOut.mockReset().mockResolvedValue(undefined)
})
afterEach(() => {
  menu.destroy()
  host.remove()
})

describe('the button', () => {
  it('shows up to two initials and says whose account it is', () => {
    draw()
    expect(button().textContent).toBe('SS')
    expect(button().getAttribute('aria-label')).toBe('Account: Sam Sample')
    expect(button().getAttribute('aria-haspopup')).toBe('menu')
    expect(button().getAttribute('aria-expanded')).toBe('false')
  })

  it.each([
    [{ name: 'Ana Maria de la Cruz' }, 'AC'],
    [{ name: 'émile' }, 'É'],
    [{ name: '', email: '_9lives@example.test' }, '9'],
    [{ name: null, email: null }, '']
  ])('initials of %o are "%s"', (person, letters) => {
    expect(initialsOf(person)).toBe(letters)
  })

  it('shows a figure while neither name nor mail is known', () => {
    draw({ person: { name: '', email: '' } })
    expect(button().querySelector('svg')).not.toBeNull()
    expect(button().getAttribute('aria-label')).toBe('Account')
  })

  it('shows the picture, and the initials when it does not load', () => {
    draw({ person: { name: 'Sam Sample', picture: 'https://pictures.example.test/sam.png' } })
    const image = button().querySelector('img')!
    expect(image.getAttribute('src')).toBe('https://pictures.example.test/sam.png')
    expect(image.alt).toBe('')
    image.dispatchEvent(new Event('error'))
    expect(button().textContent).toBe('SS')
  })
})

describe('signed out', () => {
  it('is one button, Sign in, that waits while it signs in', () => {
    const signIn = vi.fn()
    draw({ person: null, signIn })
    expect(root().querySelectorAll('button')).toHaveLength(1)
    expect(button().textContent).toBe('Sign in')
    button().click()
    menu.update({ signingIn: true })
    expect(button().textContent).toBe('Signing in…')
    button().click()
    expect(signIn).toHaveBeenCalledTimes(1)
  })

  it('draws nothing until it is known who is signed in, and no button where one cannot sign in', () => {
    draw({ person: undefined, signIn: vi.fn() })
    expect(root().querySelector('button')).toBeNull()
    menu.update({ person: null, signIn: undefined })
    expect(root().querySelector('button')).toBeNull()
    menu.update({ person: { name: 'Sam Sample' } })
    expect(button().textContent).toBe('SS')
  })

  it('closes the open menu when the person signs out elsewhere', () => {
    draw({ signIn: vi.fn() })
    button().click()
    menu.update({ person: null })
    expect(root().querySelector('[role=menu]')).toBeNull()
    expect(button().textContent).toBe('Sign in')
  })
})

describe('the menu', () => {
  const items: AccountMenuOptions['items'] = [
    { id: 'share', label: 'Share printers', icon: 'M0 0', badge: { text: '2', label: '2 waiting' }, select: vi.fn() },
    { id: 'theme', label: 'Theme: Dark', icon: 'M0 0', stay: true, select: vi.fn() }
  ]

  it('is who you are, Manage account, the site\'s own rows, Sign out', () => {
    draw({ items })
    button().click()
    expect(root().querySelector('.who')!.textContent).toBe('SSSam Samplesam@example.test')
    expect(labels()).toEqual(['Manage account', 'Share printers2', 'Theme: Dark', 'Sign out'])
    const manage = rows()[0]
    expect(manage.getAttribute('href')).toBe('https://accounts.example.test/account')
    expect([manage.getAttribute('target'), manage.getAttribute('rel')]).toEqual(['_blank', 'noopener'])
    expect(manage.getAttribute('aria-label')).toBe('Manage account, opens in a new tab')
    expect(root().querySelector('.badge')!.getAttribute('aria-label')).toBe('2 waiting')
    const list = root().querySelector('[role=menu]')!
    expect(root().getElementById(list.getAttribute('aria-describedby')!)!.textContent).toContain('sam@example.test')
    expect(button().getAttribute('aria-expanded')).toBe('true')
  })

  it('stays open when a row arrives, also on a page that is not in the document yet', () => {
    host.remove()
    draw({ items: [items[1]!] })
    button().click()
    menu.update({ items })
    expect(labels()).toEqual(['Manage account', 'Share printers2', 'Theme: Dark', 'Sign out'])
  })

  it('shows a site\'s own picture across the top of the card, hidden from screen readers', () => {
    const banner = document.createElement('div')
    draw({ banner })
    button().click()
    const strip = root().querySelector('.banner')!
    expect(strip.nextElementSibling!.className).toBe('who')
    expect(strip.getAttribute('aria-hidden')).toBe('true')
    expect(strip.querySelector('slot')!.assignedElements()).toEqual([banner])
    menu.update({ person: { name: 'Sam Sample' } })
    expect(root().querySelector('.banner slot')).not.toBeNull()
  })

  it('names a person without a name by the mail address, once', () => {
    draw({ person: { email: 'sam@example.test' } })
    button().click()
    expect(root().querySelector('.who div')!.textContent).toBe('sam@example.test')
  })

  it('marks the row of the page one is on', () => {
    draw({ manage: { href: location.pathname }, items: [{ id: 'other', label: 'Other', icon: '', href: '/elsewhere' }] })
    button().click()
    expect(rows().map(row => row.getAttribute('aria-current'))).toEqual(['page', null, null])
  })

  it('closes for a row, but stays for a switch and follows its new label', () => {
    draw({ items })
    button().click()
    rows()[2].click()
    expect(items[1]!.select).toHaveBeenCalledTimes(1)
    menu.update({ items: [items[0]!, { ...items[1]!, label: 'Theme: Auto' }] })
    expect(labels()[2]).toBe('Theme: Auto')
    expect(root().activeElement).toBe(rows()[0])
    rows()[1].click()
    expect(items[0]!.select).toHaveBeenCalledTimes(1)
    expect(root().querySelector('[role=menu]')).toBeNull()
    expect(root().activeElement).toBe(button())
  })

  it('closes after a link was followed, not before', async () => {
    draw({ items: [{ id: 'other', label: 'Other', icon: '', href: '#other' }] })
    button().click()
    const link = rows()[1]
    let there = false
    host.addEventListener('click', () => { there = link.isConnected }, { once: true })
    link.click()
    expect(there).toBe(true)
    await settle()
    expect(root().querySelector('[role=menu]')).toBeNull()
    expect(root().activeElement).toBe(button())
  })

  it('unfolds a site\'s own element under its row, and keeps it unfolded when a number arrives', () => {
    const panel = document.createElement('div')
    panel.innerHTML = '<button role="menuitem">Keyboard shortcuts</button>'
    const settings = { id: 'settings', label: 'Settings', icon: '', panel }
    draw({ items: [items[0]!, settings] })
    button().click()
    const row = () => rows().find(each => each.dataset.id === 'settings')!
    expect(row().getAttribute('aria-expanded')).toBe('false')
    row().focus()
    row().click()
    expect(root().querySelector('slot')!.assignedElements()).toEqual([panel])
    expect(row().nextElementSibling!.hasAttribute('hidden')).toBe(false)
    press('ArrowDown')
    expect(document.activeElement).toBe(panel.querySelector('button'))
    press('ArrowDown', panel.querySelector('button')!)
    expect(root().activeElement!.textContent).toBe('Sign out')
    menu.update({ items: [{ ...items[0]!, badge: undefined }, settings] })
    expect(row().getAttribute('aria-expanded')).toBe('true')
    menu.close()
    button().click()
    expect(row().getAttribute('aria-expanded')).toBe('false')
  })

  it('tells the site that it opened', () => {
    const opened = vi.fn()
    draw({ opened })
    expect(opened).not.toHaveBeenCalled()
    button().click()
    expect(opened).toHaveBeenCalledTimes(1)
  })
})

describe('the keyboard', () => {
  it('opens at the first row, or the last for the up arrow, and goes round', () => {
    draw({ items: [{ id: 'one', label: 'One', icon: '' }] })
    press('ArrowDown', button())
    expect(root().activeElement).toBe(rows()[0])
    press('ArrowUp')
    expect(root().activeElement).toBe(rows()[2])
    press('ArrowDown')
    expect(root().activeElement).toBe(rows()[0])
    press('End')
    expect(root().activeElement).toBe(rows()[2])
    press('Home')
    expect(root().activeElement).toBe(rows()[0])
    press('s')
    expect(root().activeElement!.textContent).toBe('Sign out')
    press('Escape')
    press('ArrowUp', button())
    expect(root().activeElement).toBe(rows()[2])
  })

  it.each([['Escape', true], ['Tab', false]])('%s closes it and gives the focus back to the button', (key, prevented) => {
    draw()
    button().click()
    expect(press(key).defaultPrevented).toBe(prevented)
    expect(root().querySelector('[role=menu]')).toBeNull()
    expect(button().getAttribute('aria-expanded')).toBe('false')
    expect(root().activeElement).toBe(button())
  })

  it('its keys do not reach the page\'s own shortcuts', () => {
    const page = vi.fn()
    document.addEventListener('keydown', page)
    draw()
    press('ArrowDown', button())
    for (const key of ['s', 'ArrowDown', 'Enter', ' ', 'Escape']) press(key)
    document.removeEventListener('keydown', page)
    expect(page).not.toHaveBeenCalled()
  })

  it('gives a page that hands the focus back to the host the button', () => {
    draw()
    host.focus()
    expect(root().activeElement).toBe(button())
  })
})

describe('a click', () => {
  it('outside closes it, and leaves the focus where it went', () => {
    draw()
    button().click()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }))
    expect(root().querySelector('[role=menu]')).toBeNull()
  })

  it('on the button a second time closes it', () => {
    draw()
    button().click()
    button().dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }))
    button().click()
    expect(root().querySelector('[role=menu]')).toBeNull()
  })
})

describe('Sign out', () => {
  it('says that it is under way, and that the person is still signed in when it fails', async () => {
    let fail!: (reason: Error) => void
    signOut.mockReturnValueOnce(new Promise((_resolve, reject) => { fail = reject }))
    draw()
    button().click()
    const row = () => rows()[1]
    row().click()
    row().click()
    expect(row().textContent).toBe('Signing out…')
    expect(signOut).toHaveBeenCalledTimes(1)
    fail(new Error('no answer'))
    await settle()
    expect(root().querySelector('[role=alert]')!.textContent).toBe('You are still signed in. Try again.')
    expect(row().textContent).toBe('Sign out')
    row().click()
    expect(root().querySelector('[role=alert]')).toBeNull()
    await settle()
    expect(signOut).toHaveBeenCalledTimes(2)
    expect(root().querySelector('[role=menu]')).toBeNull()
  })

  it.each(['before', 'after'])('gives the keyboard Sign in when the site draws it %s signing out has finished', async (when) => {
    draw({ signIn: vi.fn() })
    if (when === 'before') signOut.mockImplementationOnce(async () => { menu.update({ person: null }) })
    button().click()
    rows()[1].focus()
    rows()[1].click()
    await settle()
    if (when === 'after') menu.update({ person: null })
    expect(root().activeElement!.textContent).toBe('Sign in')
  })
})
