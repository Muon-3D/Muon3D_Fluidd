import { test } from '../fixtures'
import { usePrinter, PRESETS } from './printer'
test.use({ launchOptions: { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] } })
test.skip(({ isMobile }) => isMobile)
test('model', async ({ page, open }) => {
  test.setTimeout(120_000)
  const logs: string[] = []
  page.on('console', m => { if (['warning', 'error'].includes(m.type())) logs.push(m.type() + ': ' + m.text().slice(0, 300)) })
  await usePrinter(page, PRESETS.idleHomed())
  await open('/')
  const live = page.getByTestId('m1-live')
  await live.waitFor()
  await page.waitForTimeout(20000)
  console.log('MODEL', await live.getAttribute('data-model'), await live.getAttribute('data-live'))
  console.log(logs.join('\n'))
})
