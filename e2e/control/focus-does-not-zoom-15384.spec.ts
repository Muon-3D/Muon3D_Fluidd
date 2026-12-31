/**
 * KAN-15384: an iPhone zooms the page in when a small text field takes the focus, and stays there. The top bar and its red
 * stop were off the screen until somebody dragged them back. So the page says it opens at 1 and goes no further by itself;
 * two fingers still zoom it in Safari. Other phones don't zoom by themselves, and there the same words would forbid two
 * fingers, so they never get them.
 */
import { test, expect, ready } from '../fixtures'

const viewport = 'meta[name="viewport"]'
const PHONES = {
  iPhone: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Mobile/15E148 Safari/604.1', platform: 'iPhone', touch: 5, held: true },
  // An iPad says it is a Mac; a Mac has no touch screen.
  iPad: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Safari/605.1.15', platform: 'MacIntel', touch: 5, held: true },
  'Chrome on iOS': { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1', platform: 'iPhone', touch: 5, held: false },
  'App web view': { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', platform: 'iPhone', touch: 5, held: false },
  Mac: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Safari/605.1.15', platform: 'MacIntel', touch: 0, held: false },
  Android: { userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36', platform: 'Linux armv81', touch: 5, held: false }
}

for (const [name, phone] of Object.entries(PHONES)) {
  test(`${name}: ${phone.held ? 'a field that takes the focus leaves the page as large as it is' : 'the page may be zoomed in as before'}`, async ({ page }) => {
    await page.addInitScript(({ userAgent, platform, touch }) => {
      for (const [key, value] of Object.entries({ userAgent, platform, maxTouchPoints: touch })) Object.defineProperty(navigator, key, { get: () => value })
    }, phone)
    await page.goto('/')
    await ready(page)
    const content = await page.locator(viewport).getAttribute('content')
    expect(content).toContain('width=device-width')
    if (phone.held) expect(content).toMatch(/maximum-scale=1(?:\.0)?(?:,|$)/)
    else expect(content).not.toContain('maximum-scale')
    expect(content).not.toContain('user-scalable')
  })
}
