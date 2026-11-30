// Scratch (not committed): CT-06 screenshots.
import { test } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

test('CT-06', async ({ page, open, isMobile }) => {
  await usePrinter(page, PRESETS.idleHomed({ position: [100, 100, 10] }))
  await open('/control')
  const move = page.getByTestId('control-move')
  await move.scrollIntoViewIfNeeded()
  await page.waitForTimeout(800)
  await move.screenshot({ path: `C:/Users/jack/OneDrive/Desktop/Coding/Muon/control-mockups/v3/done-1112/CT-06-${isMobile ? 'phone' : 'desktop'}.png` })
})
