/** A short film of the stage: OUT=<file.webm> LOOK=new|today THEME=dark|light [E2E_SOFTWARE_GL=1]. Heating, then a print that runs. */
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { readdirSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { useAppearance } from '../theme'
import { useScene, statusOf } from './scene'

const [W, H] = (process.env.SIZE || '1440x900').split('x').map(Number)
test.use({ webgl: true, viewport: { width: W, height: H } })

interface Shot { at: number, jpeg: Buffer }
async function film (page: Page, seconds: number, act: () => Promise<void>): Promise<Buffer[]> {
  const cdp = await page.context().newCDPSession(page)
  const shots: Shot[] = []
  cdp.on('Page.screencastFrame', e => {
    shots.push({ at: e.metadata.timestamp!, jpeg: Buffer.from(e.data, 'base64') })
    cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {})
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 94, maxWidth: W, maxHeight: H, everyNthFrame: 1 })
  const from = Date.now() / 1000
  await act()
  await cdp.send('Page.stopScreencast')
  console.log('frames', shots.length, 'in', seconds, 's')
  // Thirty pictures a second, each the newest there was.
  return Array.from({ length: seconds * 30 }, (_, i) => {
    let k = 0
    while (k + 1 < shots.length && shots[k + 1].at <= from + i / 30) k++
    return shots[k].jpeg
  })
}
function write (frames: Buffer[], out: string) {
  const dir = `${homedir()}/Library/Caches/ms-playwright`
  const at = readdirSync(dir).find(f => f.startsWith('ffmpeg'))!
  const bin = `${dir}/${at}/ffmpeg-mac`
  return new Promise<void>((resolve, reject) => {
    const p = spawn(bin, ['-loglevel', 'error', '-f', 'image2pipe', '-avioflags', 'direct', '-fpsprobesize', '0', '-probesize', '32', '-analyzeduration', '0', '-c:v', 'mjpeg', '-r', '30', '-i', '-', '-y', '-an', '-r', '30', '-c:v', 'vp8', '-qmin', '0', '-qmax', '30', '-crf', '6', '-b:v', '9M', '-deadline', 'good', '-cpu-used', '1', '-threads', '4', out], { stdio: ['pipe', 'inherit', 'inherit'] })
    p.on('error', reject)
    p.on('exit', code => code ? reject(new Error(`ffmpeg ${code}`)) : resolve())
    for (const f of frames) p.stdin.write(f)
    p.stdin.end()
  })
}

test('clip', async ({ page, open }) => {
  test.setTimeout(240_000)
  await useAppearance(page, (process.env.THEME || 'dark') as 'dark')
  await page.addInitScript(look => { localStorage.setItem('m1look', look) }, process.env.LOOK || 'new')
  const { printer, part } = await useScene(page, 'heating')
  await open('/')
  const stage = page.getByTestId('m1-live')
  await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
  await page.waitForTimeout(3500)
  const close = page.locator('.v-snack__wrapper button, [data-tid="toast-close"]').first()
  if (await close.isVisible().catch(() => false)) await close.click()
  await page.waitForTimeout(600)
  const heat = Number(process.env.HEAT || 4)
  const print = Number(process.env.PRINT || 6)
  const warm = await film(page, heat, async () => {
    for (let i = 0; i < heat * 4; i++) {
      const k = i / (heat * 4)
      printer.report({ extruder: { temperature: 118 + 92 * k, target: 220 }, heater_bed: { temperature: 44 + 13 * k, target: 60 } })
      await page.waitForTimeout(250)
    }
  })
  printer.report(statusOf('printing', part, 0.4))
  await page.waitForTimeout(Number(process.env.SETTLE || 6000))
  const started = Date.now()
  const runs = await film(page, print, async () => {
    while (Date.now() - started < print * 1000 + 100) {
      const p = part.run(0.4, ((Date.now() - started) / 1000) * 95)
      printer.report({
        motion_report: { live_position: [p.x, p.y, p.z, 0], live_velocity: 95, live_extruder_velocity: 4 },
        toolhead: { position: [p.x, p.y, p.z, 0] },
        virtual_sdcard: { file_position: p.filePosition },
        extruder: { temperature: 219.5 + Math.random() * 0.6, target: 220 }
      })
      await page.waitForTimeout(250)
    }
  })
  await write([...warm, ...runs], process.env.OUT!)
})
