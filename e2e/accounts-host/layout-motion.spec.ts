import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { forEachTheme } from './themes'

const art = (page: Page) => page.locator('.auth-art')
const next = (page: Page) => page.getByRole('button', { name: 'Continue' })
const password = (page: Page) => page.getByRole('textbox', { name: 'Probe password' })
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })
const sceneRequests = '**/vendor/muon3d-scenes/**'

async function openWithStill (page: Page) {
  // Form and layout assertions use the still so continuous WebGL does not contend with the browser workers.
  await page.route('**/vendor/muon3d-scenes/element.js', route => route.abort())
  await page.goto('/__layout')
}

async function sampleMotion (page: Page, direction: 'fwd' | 'back') {
  await page.evaluate(direction => {
    document.addEventListener('transitionrun', event => {
      if (!(event instanceof TransitionEvent) || event.propertyName !== 'opacity') return
      const screen = event.target
      if (!(screen instanceof HTMLElement)) return
      const phase = ['leave', 'enter'].find(phase => screen.classList.contains(`auth-${direction}-${phase}-active`))
      if (!phase) return
      const style = getComputedStyle(screen)
      const transitions = screen.getAnimations().filter(
        (animation): animation is CSSTransition => animation instanceof CSSTransition
      )
      const frames = (property: string) => {
        const effect = transitions.find(transition => transition.transitionProperty === property)?.effect
        return effect instanceof KeyframeEffect ? effect.getKeyframes() : []
      }
      const transform = frames('transform')[phase === 'leave' ? 1 : 0]?.transform
      document.body.dataset[`motion${phase}`] = JSON.stringify({
        duration: style.transitionDuration,
        transform: style.transform,
        x: new DOMMatrixReadOnly(typeof transform === 'string' ? transform : undefined).m41,
        opacity: frames('opacity').map(frame => Number(frame.opacity))
      })
    })
  }, direction)
}

async function motion (page: Page, phase: 'leave' | 'enter') {
  const attr = `data-motion${phase}`
  await expect(page.locator('body')).toHaveAttribute(attr, /"duration"/)
  return JSON.parse((await page.locator('body').getAttribute(attr))!) as {
    duration: string
    transform: string
    x: number
    opacity: number[]
  }
}

forEachTheme(theme => {
  test('2.3 art panel is the left 42% on desktop and a 160 px band on phone', async ({ page }, info) => {
    await openWithStill(page)
    await expect(heading(page, 'Layout probe')).toBeVisible()
    const panel = (await art(page).boundingBox())!
    const column = (await page.locator('.auth-col').boundingBox())!
    const width = page.viewportSize()!.width
    if (width >= 1024) {
      expect(panel.x).toBe(0)
      expect(Math.abs(panel.width - width * 0.42)).toBeLessThanOrEqual(1)
      expect(column.width).toBe(420)
      expect(column.x - panel.width).toBe(96)
      expect(column.y).toBe(64)
    } else {
      expect(panel.width).toBe(width)
      expect(panel.height).toBe(160)
      expect(column.y).toBe(184)
    }

    for (const step of ['choose', 'password']) {
      if (step === 'password') {
        await next(page).click()
        await expect(password(page)).toBeFocused()
      }
      const still = page.locator(`img.art-still[src*="signin-${step}-${theme}"]`)
      await expect.poll(() => still.evaluateAll(images =>
        images.some(image => (image as HTMLImageElement).naturalWidth > 0)
      )).toBe(true)
      const name = `${info.project.name}-${theme}-${step}.png`
      const path = info.outputPath(name)
      await page.screenshot({ path, scale: 'css' })
      await info.attach(name, { path, contentType: 'image/png' })
    }
  })

  test('2.4 forward transition runs 240 ms enter and 120 ms leave', async ({ page }) => {
    await openWithStill(page)
    await expect(next(page)).toBeVisible()
    await sampleMotion(page, 'fwd')
    await next(page).click()

    const leave = await motion(page, 'leave')
    const enter = await motion(page, 'enter')
    expect(leave.duration).toBe('0.12s, 0.12s')
    expect(enter.duration).toBe('0.24s, 0.24s')
    expect(leave.x).toBeLessThan(0)
    expect(enter.x).toBeGreaterThan(0)
    await expect(password(page)).toBeFocused()

    await page.reload()
    await expect(next(page)).toBeVisible()
    await sampleMotion(page, 'back')
    await next(page).click()
    await expect(password(page)).toBeFocused()
    await page.goBack()
    expect((await motion(page, 'leave')).x).toBeGreaterThan(0)
    expect((await motion(page, 'enter')).x).toBeLessThan(0)
    await expect(page.getByRole('textbox', { name: 'Probe email' })).toBeFocused()
  })

  test('2.4 Change runs the mirrored transition', async ({ page }) => {
    await openWithStill(page)
    await page.getByRole('textbox', { name: 'Probe email' }).fill('probe@example.com')
    await next(page).click()
    await expect(password(page)).toBeFocused()
    await sampleMotion(page, 'back')
    await page.getByRole('button', { name: 'Change' }).click()

    const leave = await motion(page, 'leave')
    const enter = await motion(page, 'enter')
    expect(leave.duration).toBe('0.12s, 0.12s')
    expect(enter.duration).toBe('0.24s, 0.24s')
    expect(leave.x).toBeGreaterThan(0)
    expect(enter.x).toBeLessThan(0)
    await expect(heading(page, 'Layout probe')).toBeFocused()
    await expect(page.getByRole('textbox', { name: 'Probe email' })).toHaveValue('probe@example.com')
  })

  test('R-125 reduced motion uses opacity only', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openWithStill(page)
    await expect(next(page)).toBeVisible()
    await sampleMotion(page, 'fwd')
    await next(page).click()

    const leave = await motion(page, 'leave')
    const enter = await motion(page, 'enter')
    expect(leave.transform).toBe('none')
    expect(enter.transform).toBe('none')
    expect(leave.opacity).toEqual([1, 0])
    expect(enter.opacity).toEqual([0, 1])
    await expect(heading(page, 'Second screen')).toBeVisible()
    await expect(page.locator('.auth-screen')).toHaveCSS('opacity', '1')
  })

  test('2.3 form works with every scene request blocked', async ({ page }) => {
    const blocked: string[] = []
    await page.route(sceneRequests, route => {
      blocked.push(route.request().url())
      return route.abort()
    })
    await page.goto('/__layout')
    const email = page.getByRole('textbox', { name: 'Probe email' })
    await email.fill('probe@example.com')
    await expect(email).toHaveValue('probe@example.com')
    await next(page).click()
    await expect(password(page)).toBeFocused()
    await expect.poll(() => blocked.some(url => url.includes('.webp'))).toBe(true)
    await expect(art(page)).toBeVisible()
    await expect(art(page)).toHaveCSS('background-color', await page.locator('body').evaluate(
      body => getComputedStyle(body).backgroundColor
    ))
  })

  test('R-004 art panel background equals --m3d-bg', async ({ page }) => {
    await openWithStill(page)
    await expect(art(page)).toHaveCSS('background-color', await page.evaluate(() => {
      const swatch = document.createElement('span')
      swatch.style.backgroundColor = 'var(--m3d-bg)'
      document.body.append(swatch)
      const color = getComputedStyle(swatch).backgroundColor
      swatch.remove()
      return color
    }))
  })

  test('5.2 wordmark is Krona One 18 px with no letter spacing and the font is loaded', async ({ page }) => {
    await openWithStill(page)
    const wordmark = page.locator('.auth-wordmark')
    await expect(wordmark).toHaveText('MUON3D')
    await expect(wordmark).toHaveCSS('font-family', /^["']?Krona One["']?(?:,|$)/)
    await expect(wordmark).toHaveCSS('font-size', '18px')
    await expect(wordmark).toHaveCSS('line-height', '20px')
    await expect(wordmark).toHaveCSS('letter-spacing', /^(normal|0px)$/)
    expect(await page.evaluate(async () => {
      await document.fonts.ready
      return document.fonts.check('18px "Krona One"') &&
        Array.from(document.fonts).some(face => face.family === 'Krona One' && face.status === 'loaded')
    })).toBe(true)
  })

  test('5.2 footer links open in a new tab and say so', async ({ page }) => {
    await openWithStill(page)
    for (const [label, href] of [
      ['Privacy', '/legal/privacy'],
      ['Terms', '/legal/terms'],
      ['Help', 'https://control.muon3d.com/help']
    ]) {
      const link = page.getByRole('link', { name: `${label} ↗ (opens in a new tab)`, exact: true })
      await expect(link).toHaveAttribute('href', href)
      await expect(link).toHaveAttribute('target', '_blank')
      await expect(link).toHaveAttribute('rel', 'noopener')
    }
    expect(readFileSync('src/accounts/services/links.ts', 'utf8')).not.toMatch(/\bimport\b/)
  })

  test('5.3 H1 is 26 px over 32 px at weight 700', async ({ page }) => {
    await openWithStill(page)
    const h1 = heading(page, 'Layout probe')
    await expect(h1).toHaveCSS('font-size', '26px')
    await expect(h1).toHaveCSS('line-height', '32px')
    await expect(h1).toHaveCSS('font-weight', '700')
  })

  test('2.3 the still loads before the scene core is requested', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const core = page.waitForResponse('**/vendor/muon3d-scenes/core.js')
    await page.goto('/__layout')
    await (await core).finished()
    const entries = await page.evaluate(() => performance.getEntriesByType('resource')
      .map(entry => entry as PerformanceResourceTiming)
      .map(({ name, startTime, responseEnd }) => ({ name, startTime, responseEnd })))
    const stillEntry = entries.find(entry => entry.name.includes('/stills/iso-converge/signin-choose-'))
    const coreEntry = entries.find(entry => entry.name.endsWith('/core.js'))
    expect(stillEntry?.responseEnd).toBeGreaterThan(0)
    expect(coreEntry?.startTime).toBeGreaterThanOrEqual(stillEntry!.responseEnd)
  })
})
