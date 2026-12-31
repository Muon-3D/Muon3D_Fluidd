import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { parse } from 'postcss'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// Exercise the selectors against detached layers. Only the browser spec checks geometry.
const sass = createRequire(import.meta.url)('sass')
const css = sass.renderSync({ outputStyle: 'compressed', data: readFileSync('src/scss/muon3d-frame.scss', 'utf8') }).css.toString()
// jsdom does not evaluate @supports. Exercise both outcomes on the compiled sheet.
function withHas (supported: boolean, narrow = false, short = false) {
  const root = parse(css)
  root.walkAtRules('supports', rule => {
    if (rule.params !== 'selector(:has(*))') return
    if (supported) rule.replaceWith(...rule.nodes!)
    else rule.remove()
  })
  root.walkAtRules('media', rule => {
    const phone = ['(width < 400px)', '(width < 600px)'].includes(rule.params)
    if ((narrow && phone) || (short && rule.params.includes('height <'))) rule.replaceWith(...rule.nodes!)
  })
  return root.toString()
}

const style = (selector: string) => getComputedStyle(document.querySelector(selector)!)

describe('KAN-14806 notice strip', () => {
  const app = document.createElement('div')
  const sheet = document.createElement('style')
  beforeEach(() => {
    sheet.textContent = withHas(true, true)
    document.head.append(sheet)
    app.className = 'v-application muon-shell'
    app.setAttribute('data-notice-room', '')
    app.innerHTML = `<div class="stop-notice">
      <i class="stop-notice__icon"></i>
      <div class="stop-notice__text stop-notice__text--paired"><strong>Title</strong><span>Detail</span></div>
      <div class="stop-notice__more" hidden><small>Switch it off at the power</small><span>↕ More</span></div>
      <div class="stop-notice__strip" hidden><b>Not confirmed</b><bdi>M1</bdi><small>Switch it off at the power</small></div>
      <button data-tid="stop-try-again" class="cbtn cbtn--danger">Try again</button>
      <button data-tid="stop-not-mine"></button><button class="stop-notice__close"></button>
    </div>`
    document.body.append(app)
  })
  afterEach(() => {
    app.remove()
    sheet.remove()
  })

  it('falls back as a whole without :has(), including the clearance and pinned menu', () => {
    const fallback = withHas(false)
    expect(fallback).not.toMatch(/--notice-edge|--notice-room|--pin-inset|stop-notice|stop-not-mine/)
  })

  it('has no height limit above the phone breakpoint with no layer', () => {
    sheet.textContent = withHas(true)
    for (const selector of ['.stop-notice', '.stop-notice__text']) {
      expect(['', 'none']).toContain(style(selector).maxHeight)
    }
    expect(style('.stop-notice__more').display).toBe('none')
  })

  it('keeps the title and actions above the advice with only the last row shrinkable', () => {
    const notice = style('.stop-notice')
    expect(notice.getPropertyValue('--notice-title')).toBe('1.25em')
    expect(notice.getPropertyValue('--notice-actions')).toBe('44px')
    expect(notice.getPropertyValue('--notice-advice')).toBe('max(14px, 0.85em)')
    expect(notice.minHeight).toBe('calc(var(--notice-title) + var(--notice-actions) + var(--notice-advice) + 20px)')
    expect(notice.gridTemplateRows).toBe('var(--notice-title) var(--notice-actions) var(--notice-advice) minmax(0, 1fr)')
    expect(style('.stop-notice__strip').gridArea).toBe('1/2/2/-1')
    expect(style('.stop-notice__strip b').flexShrink).toBe('0')
    expect(style('.stop-notice__strip bdi').textOverflow).toBe('ellipsis')
    expect(style('[data-tid="stop-try-again"]').gridArea).toBe('2/1/3/3')
    expect(style('.stop-notice__close').gridArea).toBe('2/3')
    expect(style('.stop-notice__more').gridArea).toBe('3/1/4/-1')
    expect(style('.stop-notice__text').gridArea).toBe('4/1/5/-1')
    expect(style('.stop-notice__strip small').display).toBe('none')
  })

  it('fits the phone notice above the menu and shows the cue only for scrolling words', () => {
    expect(style('.stop-notice').maxHeight).toContain('var(--notice-space')
    expect(style('.stop-notice__more').display).toBe('flex')
    expect(style('.stop-notice__more span').display).toBe('none')
    app.querySelector('.stop-notice')!.setAttribute('data-overflow', '')
    expect(style('.stop-notice__more').display).toBe('flex')
    expect(style('.stop-notice__more span').display).not.toBe('none')
    app.insertAdjacentHTML('beforeend', '<div class="v-dialog--active command-bar__dialog"></div>')
    expect(style('.stop-notice__more').display).toBe('none')
  })

  it('gives retry a fixed width in the narrow strip', () => {
    app.insertAdjacentHTML('beforeend', '<div class="v-dialog--active command-bar__dialog"></div>')
    expect(style('[data-tid="stop-try-again"]').width).toBe('78px')
  })

  it('has a working vh declaration before every dvh override, including inside custom properties', () => {
    const root = parse(css)
    root.walkDecls(decl => {
      if (!decl.value.includes('100dvh')) return
      const fallback = decl.value.replace('100dvh', '100vh')
      if (decl.prop.startsWith('--')) {
        // Custom properties accept even invalid lengths, so the override needs a feature test.
        expect(decl.parent!.parent).toMatchObject({ type: 'atrule', name: 'supports', params: '(height: 100dvh)' })
        const previous = decl.parent!.parent!.prev()
        expect(previous).toMatchObject({ type: 'rule', selector: '.muon-shell' })
        if (previous?.type === 'rule') {
          expect(previous.nodes).toContainEqual(expect.objectContaining({ prop: decl.prop, value: fallback }))
        }
      } else {
        expect(decl.prev()).toMatchObject({ prop: decl.prop, value: fallback })
      }
    })
  })

  it('leaves retry at its usual width where the strip has room', () => {
    sheet.textContent = withHas(true)
    app.insertAdjacentHTML('beforeend', '<div class="v-dialog--active command-bar__dialog"></div>')
    const retry = style('[data-tid="stop-try-again"]')
    expect(retry.whiteSpace).toBe('nowrap')
    expect(retry.height).toBe('40px')
  })

  it('leaves the full title readable when there is no short wording', () => {
    app.querySelector('.stop-notice__strip')!.remove()
    app.querySelector('.stop-notice')!.classList.add('stop-notice--fallback')
    app.querySelector('.stop-notice__text')!.classList.remove('stop-notice__text--paired')
    expect(style('.stop-notice__text').gridArea).toBe('1/2/2/-1')
    app.insertAdjacentHTML('beforeend', '<div class="v-dialog--active command-bar__dialog"></div>')
    expect(style('strong').whiteSpace).not.toBe('nowrap')
    expect(style('.stop-notice__text').overflowY).toBe('auto')
    expect(style('.stop-notice__text').position).not.toBe('absolute')
  })

  it('keeps advice and a cue beside a scrolling fallback when the strip wording fails', () => {
    app.querySelector('.stop-notice__strip')!.remove()
    app.querySelector('.stop-notice')!.classList.add('stop-notice--fallback')
    app.querySelector('.stop-notice__text')!.classList.remove('stop-notice__text--paired')
    app.querySelector('.stop-notice')!.setAttribute('data-overflow', '')
    app.insertAdjacentHTML('beforeend', '<div class="v-dialog--active command-bar__dialog"></div>')
    for (const narrow of [false, true]) {
      sheet.textContent = withHas(true, narrow)
      expect(style('.stop-notice__more').display).toBe('flex')
      expect(style('.stop-notice').height).toBe('44px')
      expect(style('[data-tid="stop-try-again"]').gridRow).toBe('1/3')
    }
  })

  it('limits scrolling to the words with an ordinary dialog, inactive menus and a header stop', () => {
    app.insertAdjacentHTML('beforeend', `<div class="v-dialog--active"></div>
      <div class="v-menu__content menu-with-stop"></div><div class="command-bar__dialog"></div>
      <div class="menuable__content__active muon-account__menu"></div><span data-tid="estop"></span>`)
    expect(style('.stop-notice__text').overflowY).toBe('auto')
    expect(style('.stop-notice__text').maxHeight).toBeTruthy()
    expect(style('.stop-notice').overflowY).not.toBe('auto')
    expect(style('.stop-notice__close').display).not.toBe('none')
    expect(style('[data-tid="stop-not-mine"]').display).not.toBe('none')
  })

  it('uses only the opening decision for detached layers', () => {
    app.insertAdjacentHTML('beforeend', `<div class="v-dialog__content">
      <div class="v-dialog command-bar__dialog"></div>
      <div class="v-dialog printer-switch__sheet"></div>
    </div>
    <div class="v-menu__content printer-switch__menu"></div>
    <div class="v-menu__content menu-with-stop"></div>
    <div class="v-menu__content"><div class="acct-menu__stop"></div></div>
    <div class="v-menu__content"><div class="stop-menu__stop"></div></div>`)
    const notice = app.querySelector('.stop-notice')!
    for (const room of [true, false]) {
      app.toggleAttribute('data-notice-room', room)
      for (const present of [true, false]) {
        if (present) app.append(notice)
        else notice.remove()
        app.querySelectorAll('.v-dialog, .v-menu__content').forEach(panel => {
          expect(getComputedStyle(panel)).toMatchObject({ position: room ? 'fixed' : '', maxHeight: room ? 'var(--notice-room)' : '' })
        })
      }
    }
  })

  it('aligns the list menu column at the right edge even on a wide touch screen', () => {
    app.insertAdjacentHTML('beforeend', '<table><tr><td class="hrow__more"></td></tr></table><div class="nearby-card"><button class="printer-more"></button></div>')
    expect(style('.hrow__more').textAlign).toBe('right')
    expect(style('.printer-more').alignSelf).toBe('flex-end')
    app.removeAttribute('data-notice-room')
    expect(style('.hrow__more').textAlign).not.toBe('right')
    expect(style('.printer-more').alignSelf).not.toBe('flex-end')
  })

  it('takes any extra space above a pinned card out of its scrolling panel', () => {
    app.insertAdjacentHTML('beforeend', `<div class="home-card-menu" data-pinned>
      <div class="home-card-menu__panel"></div>
    </div>`)
    expect(style('.home-card-menu').getPropertyValue('--pin-inset')).toContain('var(--notice-edge) - var(--pin-top)')
    expect(style('.home-card-menu__panel').maxHeight).toContain('var(--pin-room) - var(--pin-inset)')
    app.removeAttribute('data-notice-room')
    expect(style('.home-card-menu').getPropertyValue('--pin-inset')).toBe('')
    expect(style('.home-card-menu__panel').maxHeight).toBe('')
  })

  it.each([
    ['command-bar__dialog v-dialog--active', 'command-bar'],
    ['printer-switch__sheet v-dialog--active', 'printer-switch__sheet-body'],
    ['printer-switch__menu menuable__content__active', 'muon-switcher'],
    ['v-menu__content menuable__content__active', 'acct-menu__stop'],
    ['v-menu__content menuable__content__active', 'stop-menu__stop'],
    ['menu-with-stop menuable__content__active', 'menu-estop'],
    ['home-card-menu', 'home-card-menu__first']
  ])('shortens for %s with %s and restores on close', (layer, row) => {
    const panel = document.createElement('div')
    panel.className = layer
    if (layer === 'home-card-menu') panel.setAttribute('data-pinned', '')
    panel.innerHTML = `<div class="${row}"></div>`
    app.append(panel)
    for (const selector of ['.stop-notice__icon', '.stop-notice__close', '[data-tid="stop-not-mine"]']) expect(style(selector).display).toBe('none')
    expect(style('.stop-notice__text').display).not.toBe('none')
    expect(style('.stop-notice__strip').display).toBe('flex')
    expect(style('.stop-notice__strip b').flexShrink).toBe('0')
    expect(style('.stop-notice__strip bdi').textOverflow).toBe('ellipsis')
    expect(style('.stop-notice__strip small')).toMatchObject({ display: 'block', whiteSpace: 'nowrap' })
    expect(style('strong')).toMatchObject({ whiteSpace: 'nowrap', textOverflow: 'ellipsis' })
    expect(style('.stop-notice__text span')).toMatchObject({ position: 'absolute', display: expect.not.stringMatching(/^none$/) })
    expect(style('[data-tid="stop-try-again"]')).toMatchObject({ display: expect.not.stringMatching(/^none$/), whiteSpace: 'normal', minHeight: '40px' })
    panel.remove()
    expect(style('.stop-notice__strip small').display).toBe('none')
    for (const phone of [true, false]) {
      sheet.textContent = withHas(true, phone)
      expect(style('.stop-notice__strip').display).toBe(phone ? 'flex' : 'none')
      expect(style('strong').whiteSpace).not.toBe('nowrap')
      expect(style('.stop-notice__text').overflowY).toBe('auto')
      expect(style('.stop-notice__close').display).not.toBe('none')
    }
  })

  // Glass has the larger list inset. A narrow card can wrap to three lines
  // at 150%, each taller than the dense menu's 1rem line.
  const card = Math.ceil(3 * 21 * 1.5) + 6 + 4 + 6
  const dense = 2 * 24 + 2 * 8 + 6
  const row = Math.max(card, dense, 44 + 12)

  it.each([[56, 'width < 600px'], [64, 'width >= 600px']])('releases the strip below a %ipx bar only if the padded row cannot fit', (bar, width) => {
    const overrides: string[] = []
    parse(css).walkDecls('top', decl => {
      if (decl.value !== 'var(--muon-bar-height)') return
      const media = decl.parent!.parent!
      if (media.type === 'atrule' && media.name === 'media') overrides.push(...media.params.split(','))
    })
    expect(overrides).toContain(`(${width})and (height < ${bar + 56 + row}px)`)
  })

  it('keeps the enlarged card row and a search result inside their scrolling panels', () => {
    sheet.textContent = withHas(true, false, true)
    app.insertAdjacentHTML('beforeend', `<div class="home-card-menu" data-pinned>
      <div class="home-card-menu__panel"></div>
    </div><div class="v-dialog command-bar__dialog"><div class="command-bar"><div class="command-bar__list"></div></div></div>`)
    // jsdom discards custom properties in top. Check the winning compiled declaration.
    const tops: string[] = []
    parse(sheet.textContent).walkRules(/ \.home-card-menu\[data-pinned\]$/, rule => {
      rule.walkDecls('top', decl => { if (decl.important) tops.push(decl.value) })
    })
    expect(tops[tops.length - 1]).toBe('var(--muon-bar-height)')
    expect(style('.home-card-menu__panel').maxHeight).toBe('calc(var(--notice-room) + 56px)')
    expect(style('.command-bar').overflowY).toBe('auto')
    expect(style('.command-bar__list').minHeight).toBe('48px')
  })

  it.each([
    ['home-card-menu__item--estop', 'home-card-menu__label'],
    ['menu-estop', 'menu-estop__title'],
    ['acct-menu__stop', 'acct-menu__title'],
    ['stop-menu__stop', 'stop-menu__title']
  ])('keeps the %s menu in place and clamps only the text, with or without a notice', (row, title) => {
    const pinned = row.startsWith('home')
    app.insertAdjacentHTML('beforeend', `<div class="${pinned ? 'home-card-menu' : 'v-menu__content'}" data-pinned>
      <button class="${row}"><svg class="stop-octagon"></svg><span class="${title}">Emergency stop, ${'W'.repeat(40)}</span></button>
    </div>`)
    const horizontal = () => {
      const { left, right, width, minWidth, maxWidth } = style('[data-pinned]')
      return { left, right, width, minWidth, maxWidth }
    }
    const normal = horizontal()
    app.removeAttribute('data-notice-room')
    sheet.textContent = withHas(true, false, true)
    expect(style('.' + title).display).not.toBe('-webkit-box')
    app.setAttribute('data-notice-room', '')
    sheet.textContent = withHas(false, false, true)
    expect(horizontal()).toEqual(normal)
    sheet.textContent = withHas(true, false, true)
    for (const previous of [true, false]) {
      if (!previous) app.querySelector('.stop-notice')!.remove()
      expect(horizontal()).toEqual(normal)
      expect(style('button.' + row).overflow).not.toBe('hidden')
      expect(style('.stop-octagon').flexShrink).toBe('0')
      expect(style('.' + title)).toMatchObject({ overflow: 'hidden', display: '-webkit-box', overflowWrap: 'anywhere', lineHeight: '1.2' })
    }
  })

  it('fits the same three enlarged lines below 320px, on both sides of the clearance boundary', () => {
    const clamps: string[] = []
    parse(css).walkDecls('-webkit-line-clamp', decl => {
      expect(decl.parent!.parent!).toMatchObject({ name: 'media', params: '(height < 320px)' })
      clamps.push(decl.value)
    })
    expect(clamps).toEqual(['3'])
    const lines = Math.ceil(Number(clamps[0]) * 21 * 1.2)
    expect(lines + 6 + 4 + 6).toBeLessThanOrEqual(96) // smallest pinned card panel
    expect(lines + 16 + 6 + 2).toBeLessThanOrEqual(160 - 56) // dense row with border
  })

  it('keeps the connection flyout beside the card with its original offsets', () => {
    sheet.textContent = withHas(true, false, true)
    app.insertAdjacentHTML('beforeend', `<div class="home-card-menu" data-pinned>
      <button class="home-card-menu__item--estop"></button><div class="home-card-menu__flyout"></div>
    </div>`)
    const offsets: string[] = []
    parse(sheet.textContent).walkRules(/ \.home-card-menu__flyout$/, rule => {
      rule.walkDecls(/^(left|right|top|max-width)$/, decl => { offsets.push(decl.toString()) })
    })
    expect(offsets).toEqual([])
    expect(style('.home-card-menu__flyout').maxHeight).toBe('var(--notice-room)')
  })

  it('keeps the notice above the switcher while search reserves the strip until close', () => {
    sheet.textContent = withHas(true, false, true)
    app.insertAdjacentHTML('beforeend', `<div class="printer-switch__sheet v-dialog--active"></div>
      <div class="printer-switch__menu menuable__content__active"></div>
      <div class="v-dialog__content"><div class="v-dialog command-bar__dialog v-dialog--active">
        <div class="command-bar"></div>
      </div></div>`)
    expect(style('.stop-notice').zIndex).toBe('')
    expect(style('.printer-switch__menu').maxHeight).toBe('var(--notice-room)')
    const search = app.querySelector('.command-bar__dialog')!
    for (const stop of [false, true, false]) {
      search.querySelector('.command-bar')!.innerHTML = stop ? '<button data-tid="command-estop"></button>' : ''
      expect(style('.v-dialog__content').zIndex).toBe(stop ? '10001' : '')
      expect(style('.command-bar__dialog').maxHeight).toBe('var(--notice-room)')
      expect(style('.command-bar').maxHeight).toBe('var(--notice-room)')
      expect(style('.stop-notice').zIndex).toBe('')
    }
    search.classList.remove('v-dialog--active')
    expect(style('.v-dialog__content').zIndex).toBe('')
    app.querySelector('.stop-notice')!.remove()
    search.classList.add('v-dialog--active')
    expect(style('.v-dialog__content').zIndex).toBe('')
    expect(style('.command-bar__dialog').maxHeight).toBe('var(--notice-room)')
  })

  it.each([
    ['home-card-menu', 'home-card-menu__item--estop'],
    ['v-menu__content menu-with-stop', 'menu-estop'],
    ['v-menu__content', 'menu-estop']
  ])('keeps %s below a notice only when it lacks a stop', (layer, row) => {
    app.insertAdjacentHTML('beforeend', `<div class="${layer} menuable__content__active" data-pinned>
      <div data-action="open"><div class="v-list-item__icon"></div></div></div>`)
    const menu = app.lastElementChild!
    for (const short of [false, true]) {
      sheet.textContent = withHas(true, false, short)
      expect(getComputedStyle(menu).zIndex).toBe('9999')
      menu.insertAdjacentHTML('afterbegin', `<button class="${row}" data-action="estop"></button>`)
      expect(getComputedStyle(menu).zIndex).toBe('10001')
      menu.firstElementChild!.remove()
    }
    app.querySelector('.stop-notice')!.remove()
    expect(getComputedStyle(menu).zIndex).toBe('')
  })

  it('a closing menu goes under one that is opening, with a notice on the page too', () => {
    app.insertAdjacentHTML('beforeend', ['', ' fade-transition-leave-active'].map(state =>
      `<div class="v-menu__content menu-with-stop${state}"><button class="menu-estop"></button></div>`).join(''))
    const [closing, opening] = [app.lastElementChild!, app.lastElementChild!.previousElementSibling!]
    for (const short of [false, true]) {
      sheet.textContent = withHas(true, false, short)
      expect(getComputedStyle(opening).zIndex).toBe('10001')
      expect(getComputedStyle(closing).zIndex).toBe('10000')
    }
  })
})
