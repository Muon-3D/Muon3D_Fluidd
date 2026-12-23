/**
 * Motion, press / hover / focus (KAN-2257, motion gallery "Press, hover, focus").
 *
 * What a person sees: a button sinks a little the moment it is pressed and
 * springs back when let go; a focused button gets a ring that grows out of it;
 * a switch's thumb slides across. With reduced motion (the system setting,
 * and Control's Animations switch left on "Like this device") nothing scales.
 * Stop and E-STOP never animate their press.
 */
import { test, expect, type Page, type Locator } from '../fixtures'

// A button every Control page view has, which does nothing until clicked
// (the tests press and slide off, so it is never clicked).
const editLayout = (page: Page) => page.getByRole('button', { name: 'Edit layout' })

const scaleOf = (el: Locator) => el.evaluate(e => {
  const t = getComputedStyle(e).transform
  return t === 'none' ? 1 : new DOMMatrixReadOnly(t).a
})

const ringOf = (el: Locator) => el.evaluate(e => {
  const s = getComputedStyle(e, '::after')
  return { opacity: +s.opacity, content: s.content }
})

async function pressAndRead (page: Page, button: Locator, ms: number) {
  const box = (await button.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(ms)
  const pressed = await scaleOf(button)
  // Slide off before letting go, so the press never becomes a click.
  await page.mouse.move(1, 1)
  await page.mouse.up()
  return pressed
}

test.describe('buttons answer the finger', () => {
  test('a button sinks on press inside 80 ms and springs back when let go', async ({ page, open }) => {
    await open('/control')
    const button = editLayout(page)
    await expect(button).toBeVisible()
    expect(await scaleOf(button)).toBe(1)
    // Pressed: at 0.95 within the 80 ms press-in plus a frame or two.
    const pressed = await pressAndRead(page, button, 140)
    expect(pressed).toBeLessThan(0.96)
    expect(pressed).toBeGreaterThan(0.945)
    // Let go: back at rest once the 320 ms release has run.
    await page.mouse.move(0, 0)
    await expect.poll(() => scaleOf(button), { timeout: 2000 }).toBe(1)
  })

  test('the focus ring grows out of a button reached with the keyboard', async ({ page, open }) => {
    await open('/control')
    await expect(editLayout(page)).toBeVisible()
    let found = false
    for (let i = 0; i < 60 && !found; i++) {
      await page.keyboard.press('Tab')
      found = await page.evaluate(() => !!document.activeElement?.matches('.v-btn, .cbtn'))
    }
    expect(found).toBe(true)
    await page.evaluate(() => document.activeElement!.setAttribute('data-motion-probe', ''))
    const button = page.locator('[data-motion-probe]')
    await expect.poll(async () => (await ringOf(button)).opacity, { timeout: 2000 }).toBe(1)
    // Focus moves on: the ring leaves with it.
    await page.keyboard.press('Tab')
    await expect.poll(async () => (await ringOf(button)).opacity, { timeout: 2000 }).toBe(0)
  })

  test('E-STOP shows its press at once, with nothing easing in', async ({ page, open }) => {
    await open('/')
    const estop = page.getByTestId('estop').locator('visible=true').first()
    await expect(estop).toBeVisible()
    // Pressed: no transform eases in (it has none to ease), and nothing about
    // it is delayed; it stays exactly where it is.
    const transition = await estop.evaluate(e => getComputedStyle(e).transitionProperty)
    expect(transition).not.toMatch(/transform|all/)
    expect(await pressAndRead(page, estop, 60)).toBe(1)
  })

  test('a stop-coloured button does not sink: stopping is never eased', async ({ page, open }) => {
    await open('/control')
    await expect(editLayout(page)).toBeVisible()
    // Any stop-coloured Control button on the page (Cancel, Stop print…), else a stand-in with the same class.
    const danger = page.locator('.cbtn--danger:visible').first()
    const target = await danger.count()
      ? danger
      : await (async () => {
        await page.evaluate(() => {
          const b = document.createElement('button')
          b.className = 'cbtn cbtn--danger'
          b.textContent = 'Stop'
          b.setAttribute('data-motion-probe-stop', '')
        document.querySelector('main')!.prepend(b)
        })
        return page.locator('[data-motion-probe-stop]')
      })()
    expect(await pressAndRead(page, target, 140)).toBe(1)
  })
})

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('nothing scales when the system asks for less motion', async ({ page, open }) => {
    await open('/control')
    await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('m3d-reduced-motion'))).toBe(true)
    const button = editLayout(page)
    await expect(button).toBeVisible()
    expect(await pressAndRead(page, button, 140)).toBe(1)
  })
})

// Measured in one interleaved window (below); the frame budget is unchanged.
test('pressing buttons costs no frames: 60 a second where the page runs at 60', async ({ page, open }, info) => {
  await open('/control')
  const button = editLayout(page)
  await expect(button).toBeVisible()
  // One press before measuring anything: the first hover/press pays the
  // one-offs (layer creation for the transform, first style and paint of the
  // hover and active states) that no later press pays again.
  await pressAndRead(page, button, 120)
  const box = (await button.boundingBox())!

  // Idle and pressing frames are recorded in ONE window, alternating press
  // cycles with idle stretches, tagged in the page by the button's own mouse
  // events. Measuring idle first and pressing after (the old way) compared
  // two different moments: on a busy machine the pressing window also carried
  // every driver round-trip (boundingBox, mouse, reads) that the idle window
  // never made, and with only a few dozen frames in 2 s its p95 was simply
  // the single worst frame in the window, hiccup included. Interleaved, a
  // hiccup lands in whichever stretch it falls in, and both stretches are
  // sampled under the same machine load and the same driver traffic.
  type FrameTimes = { frames: number; p50: number; p95: number; worst: number }
  const handle = await button.elementHandle()
  await handle.evaluate(el => {
    const w = window as unknown as { __pressFrames?: { gaps: [number, number][]; events: [number, string][] } }
    const gaps: [number, number][] = []
    const events: [number, string][] = []
    let last = 0
    const tick = (now: number) => {
      if (last) gaps.push([now, now - last])
      last = now
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    for (const type of ['mouseenter', 'pointerdown', 'mouseleave']) {
      el.addEventListener(type, e => events.push([e.timeStamp, type]))
    }
    document.addEventListener('pointerup', e => events.push([e.timeStamp, 'pointerup']))
    w.__pressFrames = { gaps, events }
  })

  // A press cycle, then an idle stretch with the mouse parked off the button.
  // The hold matches pressAndRead's. The idle stretch is made long enough
  // that, once the 320 ms release counted as pressing is over, the stretch
  // still yields a comparable number of idle frames: a p95 over far fewer
  // idle frames than pressing frames would make the idle baseline the noisy
  // side of the comparison.
  for (let i = 0; i < 8; i++) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(120)
    await page.mouse.move(1, 1)
    await page.mouse.up()
    await page.waitForTimeout(700)
  }

  const { gaps, events } = await handle.evaluate(() => (window as unknown as { __pressFrames: { gaps: [number, number][]; events: [number, string][] } }).__pressFrames)
  // A press stretch runs from the mouse reaching the button until the
  // 320 ms release after letting go (mouseleave when slid off, else the up).
  const stretches: [number, number][] = []
  let start: number | null = null
  for (const [t, type] of events) {
    if (start === null && (type === 'mouseenter' || type === 'pointerdown')) start = t
    else if (start !== null && (type === 'mouseleave' || type === 'pointerup')) {
      stretches.push([start, t + 320])
      start = null
    }
  }
  const summarise = (values: number[]): FrameTimes => {
    const sorted = [...values].sort((a, b) => a - b)
    const at = (q: number) => +(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0).toFixed(1)
    return { frames: sorted.length, p50: at(0.5), p95: at(0.95), worst: at(1) }
  }
  const pressingGaps: number[] = []
  const idleGaps: number[] = []
  for (const [end, gap] of gaps) {
    const held = stretches.some(([from, to]) => from < end && to > end - gap)
    ;(held ? pressingGaps : idleGaps).push(gap)
  }
  const idle = summarise(idleGaps)
  const t = summarise(pressingGaps)
  const result = { idle, pressing: t }
  info.annotations.push({ type: 'frame-times', description: JSON.stringify(result) })
  console.log(`[frame-times] press ${info.project.name}: ${JSON.stringify(result)}`)
  // Pressing costs no more than one extra frame at the 95th percentile.
  expect(t.p95).toBeLessThanOrEqual(Math.max(34, idle.p95 + 17))
})
