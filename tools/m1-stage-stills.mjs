// Every picture that stands in for the live 3D printer, taken from the live view itself, so that all of them show the same
// machine in the same light: the Overview's stills (src/assets/m1/m1-stage-*.webp), the pictures on the cards (m1-card-*), and
// the machine cut out of its studio, large and small (m1-cutout*). Nothing is said about any printer: no axis has a place, no
// filament a colour. Run it again when the light, the camera or the model changes.
// Usage: npm run dev, then   node tools/m1-stage-stills.mjs [http://localhost:8080] [src/assets/m1] [names, by commas]
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from '@playwright/test'

const [site = 'http://localhost:8080', out = 'src/assets/m1', only = ''] = process.argv.slice(2)
// The stage on a desk computer, at twice its size, and with more room to both sides: StageStill.vue sizes it by its height,
// as the live view does with the machine, on a wide stage and on a narrow one.
const stage = { width: 1340, height: 563, scale: 2 }
const card = { width: 500, height: 400, scale: 2 }
const PICTURES = [
  ...['dark', 'light'].flatMap(theme => [
    { name: `m1-stage-${theme}`, still: 'idle', theme, ...stage },
    { name: `m1-stage-print-${theme}`, still: 'printing', theme, ...stage },
    // Small, and on a page nearly black: more light on the machine by night, also from the front, none on what is behind it.
    { name: `m1-card-empty-${theme}`, still: 'idle', theme, key: theme === 'dark' && '1.8,5', ...card },
    { name: `m1-card-${theme}`, still: 'part', theme, key: theme === 'dark' && '1.8,5', ...card }
  ]),
  // By day's light, which stands on a dark page and on a light one.
  { name: 'm1-cutout', still: 'idle', theme: 'light', cut: true, width: 500, height: 400, scale: 2, to: 480 },
  { name: 'm1-cutout-part', still: 'part', theme: 'light', cut: true, width: 500, height: 400, scale: 2, to: 480 },
  // Shown 32 to 48 pixels wide: near enough to know the machine by, and the hose runs out of the picture.
  { name: 'm1-thumb', still: 'idle', theme: 'light', cut: true, width: 420, height: 420, scale: 3, part: [0.085, 0.01, 0.79], to: 192 },
  { name: 'm1-thumb-part', still: 'part', theme: 'light', cut: true, width: 420, height: 420, scale: 3, part: [0, 0.01, 0.86], to: 192 }
].filter(p => !only || only.split(',').includes(p.name))

const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] })
for (const { name, still, theme, cut, key, width, height, scale, part, to } of PICTURES) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale })
  const take = async (more = '') => {
    await page.goto(`${site}/src/dev/m1-stage/index.html?bare=1&theme=${theme}&still=${still}${key ? `&m1key=${key}` : ''}${more}`)
    await page.evaluate(() => window.m1Stage.ready)
    await page.waitForTimeout(3000)
    // The page server lays its errors over the page, older ones too: never a picture of those.
    if (await page.locator('vite-error-overlay').count()) throw new Error('the page server shows an error over the page; start it again')
    return (await page.screenshot()).toString('base64')
  }
  const shots = cut ? [await take('&m1cut=0'), await take('&m1cut=1')] : [await take()]
  const webp = await page.evaluate(async ({ shots, cut, part, to }) => {
    const pictures = await Promise.all(shots.map(async data => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
      const c = canvas.getContext('2d')
      c.drawImage(image, 0, 0)
      return { canvas, c }
    }))
    let [{ canvas, c }] = pictures
    if (pictures.length > 1) {
      // Before black a point is what it shows of itself; before white, that and what comes through it.
      const [black, white] = pictures.map(p => p.c.getImageData(0, 0, canvas.width, canvas.height))
      for (let i = 0; i < black.data.length; i += 4) {
        const through = Math.max(0, Math.min(1, [0, 1, 2].reduce((sum, k) => sum + white.data[i + k] - black.data[i + k], 0) / 765))
        const alpha = 1 - through
        for (let k = 0; k < 3; k++) black.data[i + k] = alpha > 0.004 ? Math.min(255, black.data[i + k] / alpha) : 0
        black.data[i + 3] = Math.round(alpha * 255)
      }
      c.putImageData(black, 0, 0)
    }
    if (part) {
      const [x, y, size] = part.map(v => Math.round(v * canvas.width))
      const near = Object.assign(document.createElement('canvas'), { width: size, height: size })
      near.getContext('2d').drawImage(canvas, -x, -y)
      canvas = near
    }
    if (cut && !part) {
      // Without the empty room round it: in a narrow place the machine is as large as it can be.
      const { width: w, height: h, data } = c.getImageData(0, 0, canvas.width, canvas.height)
      let [x0, y0, x1, y1] = [w, h, 0, 0]
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 8) continue
        const [x, y] = [((i - 3) / 4) % w, Math.floor((i - 3) / 4 / w)]
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x + 1)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y + 1)
      }
      const near = Object.assign(document.createElement('canvas'), { width: x1 - x0, height: y1 - y0 })
      near.getContext('2d').drawImage(canvas, -x0, -y0)
      canvas = near
    }
    if (to) {
      const small = Object.assign(document.createElement('canvas'), { width: to, height: Math.round(to * canvas.height / canvas.width) })
      const s = small.getContext('2d')
      s.imageSmoothingQuality = 'high'
      s.drawImage(canvas, 0, 0, small.width, small.height)
      canvas = small
    }
    return canvas.toDataURL('image/webp', 0.82).split(',')[1]
  }, { shots, cut, part, to })
  const file = path.join(out, `${name}.webp`)
  await writeFile(file, Buffer.from(webp, 'base64'))
  console.log(file, Math.round(webp.length * 0.75 / 1000), 'kB')
  await page.close()
}
await browser.close()
