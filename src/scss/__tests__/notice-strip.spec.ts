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
  if (narrow) {
    root.walkAtRules('media', rule => {
      if (rule.params === '(width < 400px)' || rule.params === '(width < 600px)') rule.replaceWith(...rule.nodes!)
    })
  }
  if (short) {
    root.walkAtRules('media', rule => {
      if (rule.params.includes('height <')) rule.replaceWith(...rule.nodes!)
    })
  }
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
    app.innerHTML = `<div class="stop-notice">
      <i class="stop-notice__icon"></i>
      <div class="stop-notice__text stop-notice__text--paired"><strong>Title</strong><span>Detail</span></div>
      <div class="stop-notice__more" hidden><small>Use its screen or unplug</small><span>↕ More</span></div>
      <div class="stop-notice__strip" hidden><b>Not confirmed</b><bdi>M1</bdi><small>Use its screen or unplug</small></div>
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

  it('reserves the same room for detached layers with or without a notice', () => {
    app.insertAdjacentHTML('beforeend', `<div class="v-dialog__content">
      <div class="v-dialog command-bar__dialog"></div>
      <div class="v-dialog printer-switch__sheet"></div>
    </div>
    <div class="v-menu__content printer-switch__menu"></div>
    <div class="v-menu__content menu-with-stop"></div>
    <div class="v-menu__content"><div class="acct-menu__stop"></div></div>
    <div class="v-menu__content"><div class="stop-menu__stop"></div></div>`)
    const panels = app.querySelectorAll('.v-dialog, .v-menu__content')
    const check = () => panels.forEach(panel => {
      expect(getComputedStyle(panel).position).toBe('fixed')
      expect(getComputedStyle(panel).maxHeight).toBe('var(--notice-room)')
    })
    check()
    app.querySelector('.stop-notice')!.remove()
    check()
  })

  it('aligns the list menu column at the right edge even on a wide touch screen', () => {
    const row = readFileSync('src/components/printers/HomeListRow.vue', 'utf8')
    const data = row.split('<style lang="scss" scoped>')[1].split('</style>')[0]
    sheet.textContent = sass.renderSync({ data }).css.toString()
    app.innerHTML = '<table><tr class="hrow"><td class="hrow__more"><button class="printer-more"></button></td></tr></table>'
    expect(style('.hrow__more').textAlign).toBe('right')
  })

  it('takes any extra space above a pinned card out of its scrolling panel', () => {
    app.insertAdjacentHTML('beforeend', `<div class="home-card-menu" data-pinned>
      <div class="home-card-menu__panel"></div>
    </div>`)
    expect(style('.home-card-menu').getPropertyValue('--pin-inset')).toContain('var(--notice-edge) - var(--pin-top)')
    expect(style('.home-card-menu__panel').maxHeight).toContain('var(--pin-room) - var(--pin-inset)')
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
    expect(style('.stop-notice__icon').display).toBe('none')
    expect(style('.stop-notice__text').display).not.toBe('none')
    expect(style('.stop-notice__strip').display).toBe('flex')
    expect(style('.stop-notice__strip b').flexShrink).toBe('0')
    expect(style('.stop-notice__strip bdi').textOverflow).toBe('ellipsis')
    expect(style('.stop-notice__strip small').display).not.toBe('none')
    expect(style('.stop-notice__strip small').whiteSpace).toBe('nowrap')
    expect(style('strong').whiteSpace).toBe('nowrap')
    expect(style('strong').textOverflow).toBe('ellipsis')
    expect(style('.stop-notice__text span').position).toBe('absolute')
    expect(style('.stop-notice__text span').display).not.toBe('none')
    expect(style('.stop-notice__close').display).toBe('none')
    expect(style('[data-tid="stop-not-mine"]').display).toBe('none')
    expect(style('[data-tid="stop-try-again"]').display).not.toBe('none')
    expect(style('[data-tid="stop-try-again"]').whiteSpace).toBe('normal')
    expect(style('[data-tid="stop-try-again"]').minHeight).toBe('40px')
    panel.remove()
    expect(style('.stop-notice__strip').display).toBe('flex')
    expect(style('.stop-notice__strip small').display).toBe('none')
    expect(style('strong').whiteSpace).not.toBe('nowrap')
    expect(style('.stop-notice__text').overflowY).toBe('auto')
    expect(style('.stop-notice__close').display).not.toBe('none')
    sheet.textContent = withHas(true)
    expect(style('.stop-notice__strip').display).toBe('none')
    expect(style('strong').whiteSpace).not.toBe('nowrap')
    expect(style('.stop-notice__text').overflowY).toBe('auto')
    expect(style('.stop-notice__close').display).not.toBe('none')
  })

  // Glass has the larger list inset. A narrow card can wrap to three lines
  // at 150%, each taller than the dense menu's 1rem line.
  const card = Math.ceil(3 * 21 * 1.5) + 6 + 4 + 6
  const dense = 2 * 24 + 2 * 8 + 6
  const row = Math.max(card, dense, 44 + 12)

  it.each([[56, 'width < 600px'], [64, 'width >= 600px']])('releases the strip below a %ipx bar only if the padded row cannot fit', (bar, width) => {
    const overrides: string[] = []
    parse(css).walkDecls('--notice-edge', decl => {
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
    </div><div class="command-bar__dialog"><div class="command-bar"><div class="command-bar__list"></div></div></div>`)
    // jsdom discards custom properties in top. Check the winning compiled declaration.
    const tops: string[] = []
    parse(sheet.textContent).walkRules('body .muon-shell .home-card-menu[data-pinned]', rule => {
      rule.walkDecls('top', decl => { if (decl.important) tops.push(decl.value) })
    })
    expect(tops[tops.length - 1]).toBe('var(--muon-bar-height)')
    expect(style('.home-card-menu__panel').maxHeight).toBe('var(--notice-room)')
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
    for (const has of [false, true]) {
      sheet.textContent = withHas(has, false, true)
      expect(horizontal()).toEqual(normal)
      if (!has) continue
      for (const previous of [true, false]) {
        if (!previous) app.querySelector('.stop-notice')!.remove()
        expect(horizontal()).toEqual(normal)
        expect(style('button.' + row).overflow).not.toBe('hidden')
        expect(style('.stop-octagon').flexShrink).toBe('0')
        const words = style('.' + title)
        expect(words.overflow).toBe('hidden')
        expect(words.display).toBe('-webkit-box')
        expect(words.overflowWrap).toBe('anywhere')
        expect(words.lineHeight).toBe('1.2')
      }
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
    expect(style('.printer-switch__menu').maxHeight).toBe('calc(var(--notice-room) - 56px)')
    const search = app.querySelector('.command-bar__dialog')!
    for (const stop of [false, true, false]) {
      search.querySelector('.command-bar')!.innerHTML = stop ? '<button data-tid="command-estop"></button>' : ''
      expect(style('.v-dialog__content').zIndex).toBe('10001')
      expect(style('.command-bar__dialog').maxHeight).toBe('calc(var(--notice-room) - 56px)')
      expect(style('.command-bar').maxHeight).toBe('calc(var(--notice-room) - 56px)')
      expect(style('.stop-notice').zIndex).toBe('')
    }
    search.classList.remove('v-dialog--active')
    expect(style('.v-dialog__content').zIndex).toBe('')
    app.querySelector('.stop-notice')!.remove()
    search.classList.add('v-dialog--active')
    expect(style('.v-dialog__content').zIndex).toBe('')
    expect(style('.command-bar__dialog').maxHeight).toBe('calc(var(--notice-room) - 56px)')
  })

  it('keeps detached printer actions without a menu-with-stop class below the notice', () => {
    app.insertAdjacentHTML('beforeend', `<div class="v-menu__content menuable__content__active">
      <div class="v-list"><div class="v-list-item" data-action="open"><div class="v-list-item__icon"></div></div></div>
    </div>`)
    const menu = app.querySelector('.v-menu__content')!
    expect(getComputedStyle(menu).zIndex).toBe('')
    sheet.textContent = withHas(true, false, true)
    expect(getComputedStyle(menu).zIndex).toBe('9999')
    menu.insertAdjacentHTML('afterbegin', '<button class="menu-estop" data-action="estop"></button>')
    expect(getComputedStyle(menu).zIndex).toBe('10001')
    menu.querySelector('.menu-estop')!.remove()
    app.querySelector('.stop-notice')!.remove()
    expect(getComputedStyle(menu).zIndex).toBe('')
  })

  it('keeps a connection panel or a tile with no stop below the verdict', () => {
    sheet.textContent = withHas(true, false, true)
    app.insertAdjacentHTML('beforeend', `<div class="home-card-menu" data-pinned></div>
      <div class="v-menu__content menu-with-stop"></div>`)
    for (const [selector, row] of [['.home-card-menu', 'home-card-menu__item--estop'], ['.menu-with-stop', 'menu-estop']]) {
      expect(style(selector).zIndex).toBe('9999')
      app.querySelector(selector)!.innerHTML = `<button class="${row}" data-action="estop"></button>`
      expect(style(selector).zIndex).toBe('10001')
    }
  })
})
