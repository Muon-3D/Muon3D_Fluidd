/** How frames are drawn without a graphics chip (or with ?m1soft): what each kind costs, and a picture of each. */
import { test, expect } from '../fixtures'
import { useAppearance } from '../theme'
import { useScene, type State } from './scene'
test.use({ webgl: true })
test('soft', async ({ page, open }) => {
  test.setTimeout(150_000)
  await useAppearance(page, (process.env.THEMES || 'dark') as 'dark')
  await page.addInitScript(soft => {
    localStorage.setItem('m1look', 'new')
    if (soft) localStorage.setItem('m1soft', soft)
    const w = window as any
    w.__hears = []
    const Real = Worker
    w.Worker = class extends Real { constructor (u: string | URL, o?: WorkerOptions) { super(u, o); this.addEventListener('message', (e: MessageEvent) => { if (e.data?.t) w.__hears.push([Math.round(performance.now()), e.data.t, e.data.how, Math.round(e.data.ms), e.data.whole, e.data.why ?? e.data.renderer]) }) } }
  }, process.env.SOFT || '')
  page.on('console', m => { if (/m1/i.test(m.text()) && m.type() !== 'log') console.log(m.type(), m.text().slice(0, 900)) })
  const { printer, part } = await useScene(page, (process.env.STATES || 'printing') as State)
  await open('/')
  const stage = page.getByTestId('m1-live')
  await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
  const out = process.env.OUT!
  await stage.screenshot({ path: `${out}/soft-first.png` })
  for (const i of [1, 2, 3]) { await page.waitForTimeout(1500); await stage.screenshot({ path: `${out}/soft-s${i}.png` }) }
  await page.waitForTimeout(4500)
  await stage.screenshot({ path: `${out}/soft-settled.png` })
  const heard = () => page.evaluate(() => { const h = (window as any).__hears; (window as any).__hears = []; return h })
  console.log('start', JSON.stringify((await heard()).slice(0, 60)))
  const b = (await stage.boundingBox())!
  await page.mouse.move(b.x + 300, b.y + 520)
  await page.mouse.down()
  for (let i = 0; i < 30; i++) { await page.mouse.move(b.x + 300 + i * 8, b.y + 520 - i, { steps: 1 }); await page.waitForTimeout(33); if (i === 20) await stage.screenshot({ path: `${out}/soft-turning.png` }) }
  await page.mouse.up()
  console.log('turn', JSON.stringify((await heard()).slice(0, 60)))
  await page.waitForTimeout(6000)
  console.log('after', JSON.stringify((await heard()).slice(0, 60)))
  await page.mouse.dblclick(b.x + 40, b.y + 540)
  await page.waitForTimeout(6000)
  await heard()
  for (let i = 0; i < 40; i++) {
    const p = part.at(0.4 + i * 0.0002)
    printer.report({ motion_report: { live_position: [p.x, p.y, p.z, 0], live_velocity: 60, live_extruder_velocity: 3 }, virtual_sdcard: { file_position: p.filePosition } })
    await page.waitForTimeout(250)
    if (i === 30) await stage.screenshot({ path: `${out}/soft-running.png` })
  }
  const run = await heard()
  console.log('run', run.length, 'in 10 s', JSON.stringify(run.slice(-40)))
})
