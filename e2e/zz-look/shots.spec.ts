/** LOOK=today|new OUT=<folder> THEMES=dark,light STATES=idle,heating,printing SIZES=1440x900,390x844 */
import { test, expect } from '../fixtures'
import { useAppearance } from '../theme'
import { useScene, type State } from './scene'

test.use({ webgl: true, deviceScaleFactor: Number(process.env.DPR || 1) })
const list = (name: string, all: string) => (process.env[name] || all).split(',')
const look = process.env.LOOK || 'today'

for (const theme of list('THEMES', 'dark,light')) {
  for (const size of list('SIZES', '1440x900,390x844')) {
    for (const state of list('STATES', 'idle,heating,printing')) {
      test(`${look} ${theme} ${size} ${state}`, async ({ page, open }) => {
        test.setTimeout(150_000)
        const [width, height] = size.split('x').map(Number)
        await page.setViewportSize({ width, height })
        await useAppearance(page, theme as 'dark' | 'light')
        await page.addInitScript(look => { localStorage.setItem('m1look', look) }, look)
        page.on('console', m => { if (/m1|WebGL|shader/i.test(m.text())) console.log(m.type(), m.text().slice(0, 600)) })
        page.on('pageerror', e => console.log('pageerror', e.message.slice(0, 300)))
        await useScene(page, state as State)
        await open('/')
        const stage = page.getByTestId('m1-live')
        await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
        await page.waitForTimeout(Number(process.env.WAIT || (state === 'printing' ? 6000 : 3500)))
        // The one-time notice about working offline would cover the stage.
        for (const close of await page.getByTestId('toast-close').all()) await close.click({ timeout: 1000 }).catch(() => {})
        await page.mouse.move(width - 5, height - 5)
        await page.waitForTimeout(700)
        const name = `${process.env.OUT}/${look}-${theme}-${size}-${state}`
        await page.screenshot({ path: `${name}.png` })
        await stage.screenshot({ path: `${name}-stage.png` })
      })
    }
  }
}
