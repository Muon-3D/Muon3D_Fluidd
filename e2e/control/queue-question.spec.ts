/**
 * KAN-13309: an idle printer may warm its bed as soon as a job is added, so Control asks about the plate first. The
 * question never covers the emergency stop, also on a small phone.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'
import { pressStopOnTop, stopBox, stopOnTop } from './stop-press'

const QUESTION = 'Boxwood warms its bed as soon as a job is added. Is its plate clear?'

/** The two reads before an add: an idle printer that warms its bed for a queued job. */
async function idleAndPreheating (page: Page) {
  const headers = { 'access-control-allow-origin': '*' }
  await page.route(
    url => url.pathname.endsWith('/printer/objects/query') && url.search === '?print_stats=state',
    route => route.fulfill({ headers, json: { result: { status: { print_stats: { state: 'standby' } } } } })
  )
  await page.route(
    url => url.pathname.endsWith('/server/config'),
    route => route.fulfill({ headers, json: { result: { config: { preheat_on_queue: { enable: true } } } } })
  )
}

async function addTwo (page: Page) {
  for (const name of ['Fan duct', 'Cable clip']) await page.getByTestId('jobs-row').filter({ hasText: name }).getByTestId('jobs-row-check').check()
  await page.locator('[data-tid="jobs-sel-queue"]:visible').click()
}

for (const size of [undefined, { width: 375, height: 667 }, { width: 375, height: 550 }]) {
  test(`adding to an idle printer's queue asks about the plate, clear of the stop ${size ? `${size.width}x${size.height}` : ''}`, async ({ page, open, isMobile }, testInfo) => {
    test.skip(!!size && !isMobile, 'phone sizes')
    if (size) await page.setViewportSize(size)
    const printer = await usePrinter(page, PRESETS.idleHomed())
    await idleAndPreheating(page)
    await open('/jobs')
    await addTwo(page)

    const dialog = page.getByTestId('confirm')
    await expect(page.getByTestId('confirm-message')).toHaveText(QUESTION)
    // The answer that adds nothing comes first.
    await expect(dialog.locator('[data-tid="confirm-cancel"], [data-tid="confirm-ok"]')).toHaveText(['Not now', 'It\'s clear, add'])
    // Also as drawn: to the left, or on top where a phone stacks them.
    await expect.poll(async () => {
      const no = (await page.getByTestId('confirm-cancel').boundingBox())!
      const yes = (await page.getByTestId('confirm-ok').boundingBox())!
      return no.y + no.height <= yes.y || (no.y < yes.y + yes.height && no.x + no.width <= yes.x)
    }).toBe(true)
    await expect.poll(() => stopOnTop(page)).toBe(true)
    const stop = await stopBox(page)
    for (const id of ['confirm-message', 'confirm-cancel', 'confirm-ok']) {
      const box = (await page.getByTestId(id).boundingBox())!
      expect(box.y >= stop.y + stop.height || box.y + box.height <= stop.y || box.x >= stop.x + stop.width || box.x + box.width <= stop.x).toBe(true)
      expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height)
    }
    await page.screenshot({ path: testInfo.outputPath('queue-question.png') })
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/queue-question-${testInfo.project.name}-${page.viewportSize()!.width}x${page.viewportSize()!.height}.png` })

    await page.getByTestId('confirm-cancel').click()
    // Gone, not only closing: a press before that is taken as the same question.
    await expect(dialog).toHaveCount(0)
    expect(printer.called('server.job_queue.post_job')).toEqual([])

    await page.locator('[data-tid="jobs-sel-queue"]:visible').click()
    await page.getByTestId('confirm-ok').click()
    await expect.poll(() => printer.called('server.job_queue.post_job').length).toBe(1)
  })
}

test('one press on STOP stops while the question is open', async ({ page, open }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed())
  await idleAndPreheating(page)
  await open('/jobs')
  await addTwo(page)
  await expect(page.getByTestId('confirm-message')).toHaveText(QUESTION)
  await pressStopOnTop(page)
  // The stop itself: it has no question, and no other dialog counts.
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
  expect(printer.called('server.job_queue.post_job')).toEqual([])
})

test('while the printer is read, the button shows it is working', async ({ page, open }) => {
  await usePrinter(page, PRESETS.idleHomed())
  await idleAndPreheating(page)
  let answer = () => {}
  const held = new Promise<void>(resolve => { answer = resolve })
  await page.route(
    url => url.pathname.endsWith('/server/config'),
    async route => { await held; await route.fallback() }
  )
  await open('/jobs')
  await addTwo(page)
  const button = page.locator('[data-tid="jobs-sel-queue"]:visible')
  await expect(button).toHaveText('Adding…')
  await expect(button).toBeDisabled()
  answer()
  await expect(page.getByTestId('confirm-message')).toHaveText(QUESTION)
})
