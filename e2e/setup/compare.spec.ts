import { readdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'

const samples = {
  en: [],
  de: ['Ist es wirklich dein Drucker?', 'Schau auf das runde Display von ', 'Sie stimmen überein', 'Sie stimmen nicht überein', 'Bildschirm dunkel?', 'Dreh den Knopf ein wenig'],
  pl: ['Czy to twoja drukarka?', 'Spójrz na okrągły ekran ', 'Zgodne', 'Różne', 'Ciemny ekran?', 'Lekko obróć pokrętło'],
  fi: ['Onko tämä varmasti tulostimesi?', 'Katso tulostimen pyöreää näyttöä. ', 'Merkit täsmäävät', 'Merkit eivät täsmää', 'Onko näyttö pimeä?', 'Käännä säädintä hieman']
}

const locales = readdirSync(new URL('../../src/locales/setup-stage/', import.meta.url))
  .filter(file => file.endsWith('.yaml')).map(file => file.slice(0, -5))
for (const language of [...locales, ...Object.keys(samples).filter(key => key !== 'en').map(key => key + '-sample')]) {
  const sample = language.endsWith('-sample') ? samples[language.split('-')[0] as keyof typeof samples] : []
  test(`both rows and decisions fit at enlarged text sizes in ${language}`, async ({ page, isMobile }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const theme = isMobile ? 'light' : 'dark'
    await page.goto(`/e2e/setup/harness.html?state=code&lang=${language}&theme=${theme}&name=` + 'W'.repeat(40))
    await expect(page.locator('main .characters span')).toHaveCount(8)
    if (sample.length) {
      await page.evaluate(strings => {
        const targets = ['h1', '.sub', '.setup-primary button', '.setup-secondary', '.links', '.links button']
        targets.forEach((selector, i) => {
          const node = document.querySelector(selector)!.firstChild!
          node.textContent = strings[i] + (i === 1 ? 'W'.repeat(40) : '')
        })
      }, sample)
    }
    for (const [width, height] of [[320, 480], [320, 568], [320, 640], [360, 640], [390, 844], [844, 390], [900, 320], [900, 600], [1024, 700], [1440, 900], [1920, 1080]]) {
      if (!sample.length && language !== 'en' && height !== 480) continue
      await page.setViewportSize({ width, height })
      for (const scale of [100, 150, 200]) {
        const result = await page.evaluate(async size => {
          document.documentElement.style.fontSize = size + '%'
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
          const copy = document.querySelector<HTMLElement>('main .copy')!
          const panel = copy.parentElement!
          const footer = panel.querySelector('footer')!
          const bounds = panel.getBoundingClientRect()
          const problems: string[] = []
          if (panel.scrollTop || copy.scrollTop || footer.scrollTop) problems.push('scrolled on arrival')
          if ([copy, footer].some(el => getComputedStyle(el).overflowY !== 'visible')) problems.push('nested scroll')
          const visible = (el: Element) => {
            const box = el.getBoundingClientRect()
            return box.top >= Math.max(0, bounds.top) - 0.5 && box.bottom <= Math.min(innerHeight, bounds.bottom) + 0.5 &&
              box.left >= 0 && box.right <= innerWidth
          }
          // Check the initial view before bringing any decision into view.
          const rows = copy.querySelector('.characters')!
          if (!visible(rows) || !Array.from(rows.querySelectorAll('span')).every(visible)) problems.push('clipped rows')
          if (footer.getBoundingClientRect().top < rows.getBoundingClientRect().bottom) problems.push('overlap')
          if (footer.getBoundingClientRect().bottom > bounds.bottom + 1 && !panel.classList.contains('more')) problems.push('missing scroll cue')
          for (const button of footer.querySelectorAll('button')) {
            if (!visible(button)) {
              if (innerHeight > 480) problems.push('unexpected scroll')
              button.scrollIntoView({ block: 'nearest' })
              if (!visible(button)) problems.push('unreachable decision')
            }
          }
          panel.scrollTop = 0
          const cell = document.querySelector<HTMLElement>('main .characters span')!
          const type = parseFloat(getComputedStyle(cell).fontSize)
          const design = new Map([[320, 58], [390, 70], [1024, innerWidth * 0.458333 / 4.5], [1440, 146]])
          const width = design.get(innerWidth)
          if (size === 100 && width && innerHeight >= 640) {
            const expected = innerWidth === 320 ? 62 : innerWidth === 390 ? 76 : innerWidth === 1440 ? 170 : width * 1.16
            if (Math.abs(type - expected) > 0.5 || Math.abs(cell.offsetWidth - width) > 0.6) problems.push('design size')
          }
          if (innerWidth === 390 && size === 200 && type < 60) problems.push('small type')
          if (type < 34) problems.push('small type')
          const [first, second] = Array.from(document.querySelectorAll('.actions button'), el => el.getBoundingClientRect())
          if (innerWidth < 600 && Math.abs(second.top - first.bottom - 12) > 0.5) problems.push('gap')
          const progress = document.querySelector('.progress')!
          if (!progress.classList.contains('line-only') && Array.from(progress.children).some(el => el.scrollWidth > el.clientWidth)) problems.push('progress')
          return problems
        }, scale)
        expect(result, `${width}×${height} at ${scale}%`).toEqual([])
        await expect(page.locator('.actions button')).toHaveCount(2)
      }
    }
  })
}

test('a long body signals scrolling until its final line is visible', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/e2e/setup/harness.html?state=nobt&text=200')
  const body = page.locator('main .copy')
  await expect(body).toHaveClass(/more/)
  await expect(page.locator('footer button')).toBeInViewport({ ratio: 1 })
  await body.evaluate(el => { el.scrollTop = el.scrollHeight })
  await expect(body).not.toHaveClass(/more/)
  const end = await body.evaluate(el => el.querySelector('li:last-child')!.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom)
  expect(end).toBeLessThanOrEqual(1)
})
