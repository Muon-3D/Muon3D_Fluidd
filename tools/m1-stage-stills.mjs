// The Overview's still pictures of the M1 (src/assets/m1/m1-stage-*.webp), taken from the live view itself, so both look the
// same: the machine as it rests, with nothing said about any printer. Run it again when the light, the camera or the model changes.
// Usage: npm run dev, then   node tools/m1-stage-stills.mjs [http://localhost:8080] [src/assets/m1]
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from '@playwright/test'

const [site = 'http://localhost:8080', out = 'src/assets/m1'] = process.argv.slice(2)
// The stage on a desk computer, at twice its size.
const size = { width: 670, height: 563 }
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] })
for (const theme of ['dark', 'light']) {
  for (const [still, name] of [['idle', 'm1-stage'], ['printing', 'm1-stage-print']]) {
    const page = await browser.newPage({ viewport: size, deviceScaleFactor: 2 })
    await page.goto(`${site}/src/dev/m1-stage/index.html?bare=1&theme=${theme}&still=${still}`)
    await page.evaluate(() => window.m1Stage.ready)
    await page.waitForTimeout(3000)
    // The page server lays its errors over the page, older ones too: never a picture of those.
    if (await page.locator('vite-error-overlay').count()) throw new Error('the page server shows an error over the page; start it again')
    const png = await page.screenshot()
    const webp = await page.evaluate(async data => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
      canvas.getContext('2d').drawImage(image, 0, 0)
      return canvas.toDataURL('image/webp', 0.82).split(',')[1]
    }, png.toString('base64'))
    const file = path.join(out, `${name}-${theme}.webp`)
    await writeFile(file, Buffer.from(webp, 'base64'))
    console.log(file, Math.round(webp.length * 0.75 / 1000), 'kB')
    await page.close()
  }
}
await browser.close()
