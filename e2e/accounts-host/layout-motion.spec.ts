import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { forEachTheme } from './themes'

const art = (page: Page) => page.locator('.auth-art')
const next = (page: Page) => page.getByRole('button', { name: 'Continue' })
const password = (page: Page) => page.getByRole('textbox', { name: 'Probe password' })
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })
const sceneRequests = '**/vendor/muon3d-scenes/**'
const elementScript = '**/vendor/muon3d-scenes/element.js'
const coreScript = '**/vendor/muon3d-scenes/core.js'

async function openWithStill (page: Page) {
  // Form and layout assertions use the still so continuous WebGL does not contend with the browser workers.
  await page.route(elementScript, route => route.abort())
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
      const matrix = new DOMMatrixReadOnly(typeof transform === 'string' ? transform : undefined)
      document.body.dataset[`motion${phase}`] = JSON.stringify({
        duration: style.transitionDuration,
        transform: style.transform,
        x: matrix.m41,
        scale: [matrix.m11, matrix.m22],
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
    scale: number[]
    opacity: number[]
  }
}

// The form side is drawn through CSS zoom (--auth-scale, KAN-9045), so computed transform offsets
// come back in design px times that scale (1.125 on the 1440x900 host-desktop project).
async function formScale (page: Page) {
  return page.locator('.auth-page').evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--auth-scale')) || 1)
}

forEachTheme(theme => {
  test('2.3 art panel is the left 42% on desktop and a 160 px band on phone', async ({ page }, info) => {
    await openWithStill(page)
    await expect(heading(page, 'Layout probe')).toBeVisible()
    const panel = (await art(page).boundingBox())!
    const column = (await page.locator('.auth-col').boundingBox())!
    const { width, height } = page.viewportSize()!
    if (width >= 1024) {
      const scale = Math.min(1.6, Math.max(1, Math.min(width / 1280, height / 800)))
      expect(panel.x).toBe(0)
      expect(Math.abs(panel.width - width * 0.42)).toBeLessThanOrEqual(1)
      expect(Math.abs(column.width - 420 * scale)).toBeLessThanOrEqual(2)
      expect(Math.abs((column.x - panel.width) - 96 * scale)).toBeLessThanOrEqual(2)
      expect(Math.abs(column.y - 64 * scale)).toBeLessThanOrEqual(2)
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
    expect(leave.x).toBeCloseTo(-12 * await formScale(page), 3)
    expect(enter.x).toBeCloseTo(16 * await formScale(page), 3)
    for (const axis of enter.scale) expect(axis).toBeCloseTo(0.985, 5)
    await expect(password(page)).toBeFocused()

    await page.reload()
    await expect(next(page)).toBeVisible()
    await sampleMotion(page, 'back')
    await next(page).click()
    await expect(password(page)).toBeFocused()
    await page.goBack()
    expect((await motion(page, 'leave')).x).toBeCloseTo(12 * await formScale(page), 3)
    const backEnter = await motion(page, 'enter')
    expect(backEnter.x).toBeCloseTo(-16 * await formScale(page), 3)
    for (const axis of backEnter.scale) expect(axis).toBeCloseTo(0.985, 5)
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
    expect(leave.x).toBeCloseTo(12 * await formScale(page), 3)
    expect(enter.x).toBeCloseTo(-16 * await formScale(page), 3)
    for (const axis of enter.scale) expect(axis).toBeCloseTo(0.985, 5)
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

  test('6.1 handoff navigates after the page opacity transition ends', async ({ page }) => {
    await openWithStill(page)
    await next(page).click()
    await expect(password(page)).toBeFocused()
    await page.locator('.auth-page').evaluate(page => {
      // Start the fade late enough to catch a timer measured from the click.
      page.style.transitionDelay = '900ms'
      page.addEventListener('transitionend', event => {
        if (event instanceof TransitionEvent && event.target === page && event.propertyName === 'opacity') {
          page.dataset.fadeEndHash = window.location.hash
          page.dataset.fadeElapsed = String(event.elapsedTime)
        }
      })
    })
    await page.getByRole('button', { name: 'Finish probe' }).click()
    await expect(page).toHaveURL(/#handoff$/)
    await expect(page.locator('.auth-page')).toHaveAttribute('data-fade-end-hash', '')
    await expect(page.locator('.auth-page')).toHaveAttribute('data-fade-elapsed', '0.24')
    await page.goto('/__layout')
  })

  test('6.1 handoff navigates when the opacity transition is disabled', async ({ page }) => {
    await openWithStill(page)
    await next(page).click()
    await expect(password(page)).toBeFocused()
    await page.locator('.auth-page').evaluate(page => {
      page.style.transition = 'none'
    })
    const hash = await page.getByRole('button', { name: 'Finish probe' }).evaluate(button => {
      button.click()
      return window.location.hash
    })
    expect(hash).toBe('#handoff')
    await expect(page).toHaveURL(/#handoff$/)
    await page.goto('/__layout')
  })

  test('6.1 browser Back cancels the pending handoff', async ({ page }) => {
    await openWithStill(page)
    const url = page.url()
    await next(page).click()
    await expect(password(page)).toBeFocused()
    await page.clock.install()
    const layout = page.locator('.auth-page')
    await layout.evaluate(page => { page.style.transitionDelay = '10s' })
    await page.getByRole('button', { name: 'Finish probe' }).click()
    await expect(layout).toHaveClass(/\bauth-page--leaving\b/)
    await page.goBack()
    await expect(page.getByRole('textbox', { name: 'Probe email' })).toBeFocused()
    await expect(layout).not.toHaveClass(/\bauth-page--leaving\b/)
    expect(page.url()).toBe(url)

    // The fallback is scheduled for the delay and fade duration plus one second.
    await page.clock.fastForward(12_000)
    expect(page.url()).toBe(url)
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

  test('5.3 H1 is Krona One 26 px over 32 px at weight 400', async ({ page }) => {
    await openWithStill(page)
    const h1 = heading(page, 'Layout probe')
    await expect(h1).toHaveCSS('font-family', /^["']?Krona One["']?(?:,|$)/)
    await expect(h1).toHaveCSS('font-size', '26px')
    await expect(h1).toHaveCSS('line-height', '32px')
    await expect(h1).toHaveCSS('font-weight', '400')
  })

  test('2.3 the still decodes before any scene script and shows until the scene is drawable', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => {
      const decode = HTMLImageElement.prototype.decode
      HTMLImageElement.prototype.decode = async function (this: HTMLImageElement) {
        await decode.call(this)
        if (this.matches('img.art-still')) this.dataset.decodedAt ??= String(performance.now())
      }

      const requestFrame = window.requestAnimationFrame.bind(window)
      const heldFrames: FrameRequestCallback[] = []
      let holdSceneFrames = true
      window.requestAnimationFrame = callback => {
        if (!holdSceneFrames || !new Error().stack?.includes('/vendor/muon3d-scenes/core.js:')) {
          return requestFrame(callback)
        }
        return requestFrame(() => {
          heldFrames.push(callback)
          document.body.dataset.sceneFrameHeld = 'true'
        })
      }
      document.addEventListener('release-scene-frames', () => {
        holdSceneFrames = false
        heldFrames.forEach(callback => requestFrame(callback))
      }, { once: true })
    })

    let releaseCore!: () => void
    const coreGate = new Promise<void>(resolve => { releaseCore = resolve })
    await page.route(coreScript, async route => {
      await coreGate
      await route.continue()
    })

    const scene = art(page).locator('muon-scene')
    const still = art(page).locator('img.art-still')
    const [elementResponse, coreResponse] = await Promise.all([
      page.waitForResponse(elementScript),
      page.waitForResponse(coreScript),
      (async () => {
        try {
          await page.goto('/__layout')
          await expect(scene).toHaveAttribute('data-state', 'loading')
          await expect(scene).toHaveCSS('opacity', '0')
          await expect(still).toBeVisible()
          await expect(still).toHaveCSS('opacity', '1')
        } finally {
          releaseCore()
        }
      })()
    ])
    expect(elementResponse.ok(), 'element.js response').toBe(true)
    expect(coreResponse.ok(), 'core.js response').toBe(true)

    try {
      await expect(page.locator('body')).toHaveAttribute('data-scene-frame-held', 'true')
      await expect(scene).toHaveAttribute('data-state', 'loading')
      await expect(scene).toHaveCSS('opacity', '0')
      await expect(still).toBeVisible()
      await expect(still).toHaveCSS('opacity', '1')
    } finally {
      await page.evaluate(() => document.dispatchEvent(new Event('release-scene-frames')))
    }

    await expect(scene).toHaveAttribute('data-state', 'reduced')
    await expect(scene).toHaveCSS('opacity', '1')
    const decodedAt = Number(await still.getAttribute('data-decoded-at'))
    const scriptStarts = await page.evaluate(() => performance.getEntriesByType('resource')
      .filter(entry => /\/vendor\/muon3d-scenes\/(?:element|core)\.js$/.test(entry.name))
      .map(entry => entry.startTime))
    expect(decodedAt).toBeGreaterThan(0)
    expect(scriptStarts).toHaveLength(2)
    expect(decodedAt).toBeLessThanOrEqual(Math.min(...scriptStarts))
  })

  test('2.3 waits for the replacement still when the scene import completes mid-decode', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => {
      const decode = HTMLImageElement.prototype.decode
      const passwordDecode = new Promise<void>(resolve => {
        document.addEventListener('release-password-still', () => resolve(), { once: true })
      })
      HTMLImageElement.prototype.decode = async function (this: HTMLImageElement) {
        await decode.call(this)
        if (this.matches('.art-still') && this.src.includes('signin-password-')) {
          this.dataset.decodeHeld = 'true'
          await passwordDecode
        } else if (this.matches('.art-still')) {
          this.dataset.decoded = 'true'
        }
      }
    })
    let releaseElement!: () => void
    const elementGate = new Promise<void>(resolve => { releaseElement = resolve })
    await page.route(elementScript, async route => {
      await elementGate
      await route.continue()
    })
    const choose = art(page).locator('img.art-still[src*="signin-choose-"]')
    const replacement = art(page).locator('img.art-still[src*="signin-password-"]')
    const scene = art(page).locator('muon-scene')
    try {
      await Promise.all([page.waitForRequest(elementScript), page.goto('/__layout')])
      await expect(choose).toHaveAttribute('data-decoded', 'true')
      await next(page).click()
      await expect(replacement).toHaveAttribute('data-decode-held', 'true')

      releaseElement()
      const registered = await page.evaluate(async () => {
        // Join the same import so the assertion runs after module evaluation.
        const entry = '/vendor/muon3d-scenes/element.js'
        await import(entry)
        return Boolean(customElements.get('muon-scene'))
      })
      expect(registered).toBe(false)
      await expect(scene).toHaveCSS('opacity', '0')
      await expect(choose).toBeVisible()
      await expect(replacement).toBeHidden()
    } finally {
      releaseElement()
      await page.evaluate(() => document.dispatchEvent(new Event('release-password-still')))
    }
    await expect(replacement).toBeVisible()
    await expect(choose).toHaveCount(0)
    await expect(scene).toHaveAttribute('data-state', 'reduced')
  })

  test('2.3 shows the plain panel when the replacement still fails and the scene is unavailable', async ({ page }) => {
    await page.route('**/signin-password-*.webp', route => route.abort())
    await Promise.all([page.waitForRequest(elementScript), openWithStill(page)])
    const still = art(page).locator('img.art-still[src*="signin-choose-"]')
    await expect.poll(() => still.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await expect(still).toBeVisible()
    await next(page).click()
    await expect(password(page)).toBeFocused()
    await expect(art(page).locator('.art-still')).toHaveCount(0)
    await expect(art(page).locator('muon-scene')).toHaveCSS('opacity', '0')
    await expect(art(page)).toHaveCSS('background-color', await page.locator('body').evaluate(
      body => getComputedStyle(body).backgroundColor
    ))
  })
})
