import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// Exercise the selectors against detached layers. Only the browser spec checks geometry.
const sass = createRequire(import.meta.url)('sass')
const css = sass.renderSync({ outputStyle: 'compressed', data: readFileSync('src/scss/muon3d-frame.scss', 'utf8') }).css.toString()
const style = (selector: string) => getComputedStyle(document.querySelector(selector)!)

describe('KAN-14806 notice strip', () => {
  const app = document.createElement('div')
  const sheet = document.createElement('style')
  sheet.textContent = css
  beforeEach(() => {
    document.head.append(sheet)
    app.className = 'v-application muon-shell'
    app.innerHTML = `<div class="stop-notice">
      <div class="stop-notice__text"><strong>Title</strong><span>Detail</span></div>
      <button data-tid="stop-try-again" class="cbtn cbtn--danger">Try again</button>
      <button data-tid="stop-not-mine"></button><button class="stop-notice__close"></button>
    </div>`
    document.body.append(app)
  })
  afterEach(() => {
    app.remove()
    sheet.remove()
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
    expect(style('strong').whiteSpace).toBe('nowrap')
    expect(style('strong').textOverflow).toBe('ellipsis')
    expect(style('.stop-notice__text span').position).toBe('absolute')
    expect(style('.stop-notice__text span').display).not.toBe('none')
    expect(style('.stop-notice__close').display).toBe('none')
    expect(style('[data-tid="stop-not-mine"]').display).toBe('none')
    expect(style('[data-tid="stop-try-again"]').display).not.toBe('none')
    panel.remove()
    expect(style('strong').whiteSpace).not.toBe('nowrap')
    expect(style('.stop-notice__text').overflowY).toBe('auto')
    expect(style('.stop-notice__close').display).not.toBe('none')
  })
})
