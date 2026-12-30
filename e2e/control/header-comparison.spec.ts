import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'

test.use({ serviceWorkers: 'block' })

test('the eight headers, selector drawings and account menu stay aligned', async ({ page }, info) => {
  await page.goto('/header-comparison.html')
  const bars = page.locator('header[data-muon-bar]')
  await expect(bars).toHaveCount(8)
  await page.evaluate(() => document.fonts.ready)
  const first = bars.first()
  for (const theme of ['dark', 'light']) {
    await page.getByRole('combobox').selectOption(theme)
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', new RegExp('/' + theme + '\\.svg$'))
    await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content', theme === 'light' ? '#f2f2f7' : '#141414')
    const geometry = await bars.evaluateAll(nodes => nodes.map(bar => {
      const rect = (selector: string) => bar.querySelector(selector)!.getBoundingClientRect()
      const a = rect('.suite__mark')
      const b = rect('.suite__product')
      const face = rect('.mh-open')
      const compact = a.width === 0
      return [bar.clientHeight, face.right, Math.abs(a.height - b.height), Math.abs(a.y - b.y), compact, b.right <= face.left]
    }))
    expect(new Set(geometry.map(g => JSON.stringify(g))).size).toBe(1)
    expect(geometry[0].slice(2)).toEqual([0, 0, false, true])
    await info.attach(theme, { body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png' })
  }
  await page.getByLabel('Staff').check()
  const elapsed = await first.getByTestId('suite-selector').evaluate(async button => {
    const start = performance.now()
    if (!(button instanceof HTMLButtonElement)) throw new Error('Expected the product button')
    button.click()
    await new Promise(requestAnimationFrame)
    return performance.now() - start
  })
  await info.attach('open to next animation frame (ms)', { body: String(elapsed), contentType: 'text/plain' })
  const tiles = first.locator('.suite-menu__tile')
  await expect(tiles).toHaveCount(9)
  for (const tile of await tiles.all()) {
    await tile.hover()
    const box = (await tile.boundingBox())!
    const drawing = (await tile.locator('svg').boundingBox())!
    expect(drawing.x).toBeGreaterThanOrEqual(box.x)
    expect(drawing.y).toBeGreaterThanOrEqual(box.y)
    expect(drawing.x + drawing.width).toBeLessThanOrEqual(box.x + box.width)
    expect(drawing.y + drawing.height).toBeLessThanOrEqual(box.y + box.height)
  }
  await info.attach('products', { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' })
  await first.getByTestId('account').click()
  await expect(first.getByTestId('account-library')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(first.getByTestId('account-profile')).toBeFocused()
  await info.attach('account', { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' })
  await page.keyboard.press('ArrowDown')
  await expect(first.getByTestId('account-models')).toBeFocused()
  await page.keyboard.press('End')
  await expect(first.getByTestId('account-sign-out')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(first.getByTestId('account')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(first.getByTestId('account-sign-out')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('topbar-sign-in')).toHaveCount(8)
  await first.getByTestId('suite-selector').press('ArrowDown')
  await expect(first.getByTestId('suite-item-control')).toBeFocused()
  await expect(first.getByRole('menuitem')).toHaveCount(6)
  await page.keyboard.press('Escape')
  await first.getByTestId('topbar-sign-in').click()
  await expect(page.getByTestId('account')).toHaveCount(8)
})

test('each profile uses the Control card and keeps its rows inside the viewport', async ({ page }) => {
  await page.goto('/header-comparison.html')
  await page.setViewportSize({ width: 1440, height: 980 })
  await page.evaluate(() => document.fonts.ready)
  const bars = page.locator('header[data-muon-bar]')
  await expect(bars).toHaveCount(8)
  for (const bar of await bars.all()) {
    await bar.getByTestId('account').click()
    const menu = bar.getByTestId('account-menu')
    const bounds = await menu.evaluate(el => {
      const box = el.getBoundingClientRect()
      const rel = (selector: string) => {
        const r = el.querySelector(selector)!.getBoundingClientRect()
        return [r.x - box.x, r.y - box.y, r.width, r.height].map(Math.round)
      }
      return { width: box.width, card: rel('.mh-card'), portrait: rel('.mh-card .mh-face'),
        name: rel('[data-tid=account-card-name]'), clipped: el.scrollWidth > el.clientWidth || box.right > innerWidth }
    })
    expect(bounds.width).toBe(320)
    expect(bounds.card).toEqual([6, 6, 308, 121])
    expect(bounds.portrait).toEqual([18, 52, 52, 52])
    expect(bounds.name.slice(0, 2)).toEqual([80, 82])
    expect(bounds.name[3]).toBe(18)
    expect(bounds.clipped).toBe(false)
    await page.keyboard.press('Escape')
    await expect(bar.getByTestId('account')).toBeFocused()
  }
})

test('later site styles leave keyboard focus and hovered links consistent', async ({ page }) => {
  await page.goto('/header-comparison.html')
  const first = page.locator('header[data-muon-bar]').first()
  await first.evaluate(bar => bar.classList.add('ss-shell'))
  await page.addStyleTag({ content: `
    .ss-shell :is(button,a,input):focus-visible { outline:2px solid red; outline-offset:2px }
    a:hover { text-decoration:underline }
  ` })
  const trigger = first.getByTestId('account')
  await trigger.press('ArrowDown')
  const link = first.getByTestId('account-library')
  await expect(link).toBeFocused()
  await expect(link).toHaveCSS('outline-offset', '-2px')
  await link.hover()
  await expect(link).toHaveCSS('text-decoration-line', 'none')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveCSS('outline-offset', '-2px')
})

test('both words fit at each breakpoint, even beside Sign in', async ({ page }, info) => {
  await page.goto('/header-comparison.html')
  const bars = page.locator('header[data-muon-bar]')
  await expect(bars).toHaveCount(8)
  await page.evaluate(() => document.fonts.ready)
  // A late global style, such as the one on Library, must not set the button geometry.
  await page.addStyleTag({ content: 'button { display:inline-flex; min-height:44px; padding:10px 20px }' })
  const guest = page.getByLabel('Guest')
  for (const width of [320, 375, 380, 390, 599, 600, 800, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const signedOut of [false, true]) {
      await guest.setChecked(signedOut)
      const errors = await bars.evaluateAll(nodes => nodes.flatMap(bar => {
        const issues = []
        const element = (selector: string) => bar.querySelector<HTMLElement>(selector)!
        const mark = element('.suite__mark')
        const product = element('.suite__product')
        const a = mark.getBoundingClientRect()
        const b = product.getBoundingClientRect()
        const trigger = element('[data-account]').getBoundingClientRect()
        const selector = element('.suite').getBoundingClientRect()
        const font = getComputedStyle(mark)
        if (!document.fonts.check(font.fontSize + ' "Krona One"') || !font.fontFamily.includes('Krona One')) issues.push('font')
        if (!a.width || !b.width || mark.scrollWidth > mark.clientWidth || product.scrollWidth > product.clientWidth) issues.push('clipped')
        if (font.fontSize !== getComputedStyle(product).fontSize || a.y !== b.y || a.height !== b.height) issues.push('alignment')
        if (selector.left < 0 || selector.right > trigger.left || trigger.right > innerWidth || b.right > selector.right) issues.push('overlap')
        if (element('[data-account]').matches('.mh-open') && (trigger.width !== 40 || trigger.height !== 40)) issues.push('avatar')
        return issues.map(issue => bar.getAttribute('data-muon-bar') + ' ' + issue)
      }))
      expect(errors, width + 'px ' + (signedOut ? 'guest' : 'signed in')).toEqual([])
      if (width === 320 && signedOut) {
        await info.attach('narrow', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })
      }
    }
  }
})

test('search gives space to the complete title and account on a tablet', async ({ page }) => {
  await page.goto('/header-comparison.html')
  const bars = page.locator('header[data-muon-bar]')
  await expect(bars).toHaveCount(8)
  await page.evaluate(() => document.fonts.ready)
  await bars.evaluateAll(nodes => {
    for (const bar of nodes) {
      const tools = document.createElement('div')
      tools.className = 'mh-tools'
      const search = document.createElement('input')
      search.type = 'search'
      search.style.cssText = 'flex:1 1 420px; min-width:0'
      const badge = document.createElement('span')
      badge.style.flex = '0 0 120px'
      tools.append(search, badge)
      bar.querySelector('.mh-account')!.before(tools)
    }
  })
  for (const width of [801, 850, 1024]) {
    await page.setViewportSize({ width, height: 900 })
    const clipped = await bars.evaluateAll(nodes => nodes.filter(bar => {
      const element = (selector: string) => bar.querySelector<HTMLElement>(selector)!
      const product = element('.suite__product')
      const box = (selector: string) => element(selector).getBoundingClientRect()
      return product.scrollWidth > product.clientWidth || box('.suite').right > box('input').left ||
        box('input').width < 1 || box('input').right > box('[data-account]').left || bar.scrollWidth > bar.clientWidth
    }).map(bar => bar.getAttribute('data-muon-bar')))
    expect(clipped, width + 'px').toEqual([])
  }
})

test('a cross-origin choice is present on the first frame before any app module', async ({ page }) => {
  // All requests, including icons, are fulfilled from local release files.
  const head = readFileSync('accounts.html', 'utf8').split('</head>')[0].split('<title>')[0]
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    const file = url.pathname.split('/').pop()!
    if (['light.svg', 'dark.svg', 'header.css', 'muon3d.theme.js'].includes(file)) {
      return route.fulfill({ path: 'public/img/muon/v1/' + file })
    }
    if (route.request().resourceType() !== 'document') return route.abort()
    return route.fulfill({ contentType: 'text/html', body: head + '</head><body><div class="mh-loading mh-page"></div></body></html>' })
  })
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector('.mh-loading')) return
      observer.disconnect()
      requestAnimationFrame(() => {
        const root = document.documentElement
        root.dataset.firstFrame = root.dataset.theme || 'unset'
        root.dataset.firstIcon = document.querySelector<HTMLLinkElement>('link[rel=icon]')?.href || 'unset'
        root.dataset.firstBackground = getComputedStyle(document.querySelector('.mh-loading')!).backgroundColor
      })
    })
    observer.observe(document, { childList: true, subtree: true })
  })
  await page.goto('https://control.muon3d.com/')
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate(mode => window.muonTheme!.set(mode), theme)
    for (const site of ['accounts', 'library', 'design', 'slicer', 'fleet', 'admin', 'observe', 'control']) {
      await page.goto('https://' + site + '.muon3d.com/')
      await expect(page.locator('html')).toHaveAttribute('data-first-frame', theme)
      await expect(page.locator('html')).toHaveAttribute('data-first-icon', new RegExp('/' + theme + '\\.svg$'))
      const background = theme === 'dark' ? 'rgb(20, 20, 20)' : 'rgb(242, 242, 247)'
      await expect(page.locator('html')).toHaveAttribute('data-first-background', background)
      await expect(page.locator('.mh-loading')).toHaveCSS('background-color', background)
      await expect(page.locator('link[rel=icon]')).toHaveAttribute('href', new RegExp('/' + theme + '\\.svg$'))
    }
  }
  await page.evaluate(() => window.muonTheme!.set('auto'))
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('https://library.muon3d.com/')
  await expect(page.locator('html')).toHaveAttribute('data-first-frame', 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('link[rel=icon]')).toHaveAttribute('href', /dark\.svg$/)
})
