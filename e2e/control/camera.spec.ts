/**
 * Camera: the printer's camera full-bleed in a 9-column tile, Snapshot and
 * Full screen on the picture, a chip per camera when there are several, and
 * the stream's details in a side tile (on a phone, in the tile's ··· menu).
 *
 * The cameras come from Moonraker's server.webcams.list, answered per test;
 * their pictures from an address the test serves (or refuses), never a real
 * camera.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAE0lEQVR4nGPQiAogCTGMahgUGgCvtHYhDo2f2wAAAABJRU5ErkJggg==', 'base64')

function webcam (uid: string, name: string, extra: Record<string, unknown> = {}) {
  return {
    uid,
    name,
    location: 'printer',
    service: 'mjpegstreamer',
    enabled: true,
    icon: 'mdiWebcam',
    target_fps: 15,
    target_fps_idle: 5,
    stream_url: `http://camera.e2e/${uid}/stream`,
    snapshot_url: `http://camera.e2e/${uid}/snapshot`,
    flip_horizontal: false,
    flip_vertical: false,
    rotation: 0,
    aspect_ratio: '16:9',
    source: 'database',
    extra_data: {},
    ...extra
  }
}

const CHAMBER = webcam('chamber', 'Chamber')
const TOOLHEAD = webcam('toolhead', 'Toolhead')
const BED = webcam('bed', 'Bed', { target_fps: 30 })

/** Answers every camera address with a picture, or refuses it (the camera is unplugged). */
async function serveCameras (page: Page, reachable = true) {
  // On the context, so a snapshot opened in a new tab is answered too.
  await page.context().route('http://camera.e2e/**', route => reachable
    ? route.fulfill({ status: 200, contentType: 'image/png', body: PNG })
    : route.abort('connectionrefused'))
}

async function withCameras (page: Page, cameras: unknown[], reachable = true) {
  await serveCameras(page, reachable)
  const printer = await usePrinter(page, PRESETS.idleHomed())
  printer.state.answer['server.webcams.list'] = { webcams: cameras }
  return printer
}

test('no camera: the page says so and offers to add one, with nothing to snapshot', async ({ page, open }) => {
  await withCameras(page, [])
  await open('/camera')
  const empty = page.getByTestId('camera-empty')
  await expect(empty).toContainText('This printer has no camera set up')
  await expect(page.getByText('Live view of')).toHaveCount(0)
  await expect(page.getByTestId('camera-tile')).toHaveCount(0)
  await expect(page.getByTestId('camera-snapshot')).toHaveCount(0)
  await empty.getByRole('link', { name: 'Add a camera' }).click()
  // Camera settings open over the page, at the stream types.
  await expect(page).toHaveURL(/\/boxwood-367a\/camera\?manage=add$/)
  await expect(page.getByTestId('camera-manage')).toBeVisible()
  await expect(page.getByTestId('camera-types')).toBeVisible()
})

test('no camera: Camera is not in the rail, and Settings leads to adding one (KAN-13414)', async ({ page, open, isMobile }) => {
  test.skip(isMobile, 'the rail is the desktop\'s list of pages')
  await withCameras(page, [])
  await open('/settings#gcodePreview')
  const pages = page.getByRole('navigation', { name: 'Pages' })
  await expect(pages.getByRole('link', { name: /^Settings/ })).toBeVisible()
  await expect(pages.getByRole('link', { name: /^Camera/ })).toHaveCount(0)
  await page.getByTestId('cameras-link').click()
  await expect(page).toHaveURL(/\/boxwood-367a\/camera\?manage=1$/)
  await expect(page.getByTestId('camera-manage')).toBeVisible()
})

test('no camera, a locked browser: Camera is not in the rail, and ?manage=add does not open the add flow', async ({ page, open, isMobile }) => {
  await serveCameras(page)
  // Protection on and this browser has no identity (the mock's `protected` level without `paired`).
  const printer = await usePrinter(page, PRESETS.idleHomed(), { components: ['database', 'file_manager', 'klippy_apis', 'machine', 'data_store', 'webcam', 'update_manager', 'history', 'muon_protection'] })
  printer.state.answer['server.webcams.list'] = { webcams: [] }
  printer.state.answer['server.muon.get_protection'] = { level: 1, name: 'protected', protected_surfaces: [], excluded_surfaces: [], caller_has_identity: false, changeable_by_caller: false }
  await open('/camera?manage=add')
  // The page knows it is locked: the settings hold the notice, not the stream types.
  await expect(page.getByTestId('camera-empty')).toContainText('Only the printer\'s owner can add a camera')
  await expect(page.getByTestId('camera-types')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Add a camera' })).toHaveCount(0)
  if (!isMobile) await expect(page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: /^Camera/ })).toHaveCount(0)
})

test('one camera: its picture fills a wide tile, with no chips, the header line and the actions', async ({ page, open, isMobile }) => {
  const printer = await withCameras(page, [CHAMBER])
  await open('/camera')
  await expect(page.getByTestId('page-title')).toHaveText('Camera')
  await expect(page.getByText('Live view of Boxwood')).toBeVisible()
  const tile = page.getByTestId('camera-tile')
  await expect(tile.locator('img')).toHaveAttribute('src', /camera\.e2e\/chamber\/stream/)
  await expect(page.getByTestId('camera-live')).toContainText('Live')
  await expect(page.getByTestId('camera-live')).toContainText('15 fps')
  await expect(page.getByTestId('camera-chips')).toHaveCount(0)
  await expect(page.getByTestId('camera-stage-snapshot')).toBeVisible()
  await expect(page.getByTestId('camera-stage-fullscreen')).toBeVisible()
  // Snapshot and Full screen are in one place: the header on a desktop, the picture on a phone.
  if (isMobile) await expect(page.getByTestId('camera-snapshot')).toHaveCount(0)
  else await expect(page.getByTestId('camera-snapshot')).toBeVisible()
  expect(printer.called('server.webcams.list').length).toBeGreaterThan(0)

  const box = await tile.boundingBox()
  const viewport = page.viewportSize()!
  if (isMobile) {
    expect(box!.width).toBeGreaterThan(viewport.width * 0.85)
    await expect(page.getByTestId('camera-info')).toHaveCount(0)
  } else {
    // Nine of twelve columns, the side tile the other three.
    const info = await page.getByTestId('camera-info').boundingBox()
    expect(box!.width).toBeGreaterThan(info!.width * 2.5)
    expect(info!.x).toBeGreaterThan(box!.x + box!.width)
  }
})

test('a rotated camera applies a quarter turn to the rendered stream', async ({ page, open }) => {
  await withCameras(page, [webcam('chamber', 'Chamber', { rotation: 90 })])
  await open('/camera')

  const image = page.getByTestId('camera-tile').locator('img')
  await expect(image).toBeVisible()
  await expect(image).toHaveCSS('transform', /^matrix\(0, [0-9.]+, -[0-9.]+, 0, 0, 0\)$/)
})

test('the stream\'s details: in the side tile, or the tile\'s ··· menu on a phone, without the address\'s secrets', async ({ page, open, isMobile }) => {
  await withCameras(page, [webcam('chamber', 'Chamber', { stream_url: 'http://viewer:hunter2@camera.e2e/chamber/stream?token=abc' })])
  await open('/camera')
  if (isMobile) {
    await page.getByTestId('camera-details-trigger').click()
  }
  const details = page.locator('#camera-details')
  await expect(details).toBeVisible()
  await expect(details).toContainText('mjpegstreamer')
  await expect(details).toContainText('15 fps, 5 idle')
  await expect(details).toContainText('Not turned')
  await expect(details).not.toContainText('hunter2')
  await expect(details).not.toContainText('abc')
  if (isMobile) {
    await page.keyboard.press('Escape')
    await expect(details).toBeHidden()
  } else {
    await expect(page.getByTestId('camera-info')).toContainText('Chamber')
    await page.getByTestId('camera-settings').click()
    await expect(page).toHaveURL(/\/boxwood-367a\/camera(\/[^?]*)?\?manage=1$/)
    await expect(page.getByTestId('camera-manage')).toBeVisible()
  }
})

test('several cameras: a chip each, the open one marked, and a chip switches the picture', async ({ page, open }) => {
  await withCameras(page, [CHAMBER, TOOLHEAD, BED])
  await open('/camera')
  const chips = page.getByTestId('camera-chips').getByRole('link')
  // In name order; the first opens.
  await expect(chips).toHaveText(['Bed', 'Chamber', 'Toolhead'])
  await expect(chips.nth(0)).toHaveAttribute('aria-current', 'page')
  await expect(page.getByTestId('camera-live')).toContainText('30 fps')
  await chips.getByText('Toolhead').click()
  await expect(page).toHaveURL(/\/boxwood-367a\/camera\/toolhead$/)
  await expect(chips.nth(2)).toHaveAttribute('aria-current', 'page')
  await expect(chips.nth(0)).not.toHaveAttribute('aria-current', 'page')
  await expect(page.getByTestId('camera-tile').locator('img')).toHaveAttribute('src', /camera\.e2e\/toolhead\/stream/)
  await expect(page.getByTestId('camera-live')).toContainText('15 fps')
})

test('a camera by its address opens that camera', async ({ page, open }) => {
  await withCameras(page, [CHAMBER, TOOLHEAD])
  await open('/camera/toolhead')
  await expect(page.getByTestId('camera-chips').getByRole('link', { name: 'Toolhead' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByTestId('camera-tile').locator('img')).toHaveAttribute('src', /toolhead\/stream/)
})

test('a camera that does not answer: the tile says so, and Retry draws it again once it does', async ({ page, open }) => {
  let reachable = false
  await page.route('http://camera.e2e/**', route => reachable
    ? route.fulfill({ status: 200, contentType: 'image/png', body: PNG })
    : route.abort('connectionrefused'))
  const printer = await usePrinter(page, PRESETS.idleHomed())
  printer.state.answer['server.webcams.list'] = { webcams: [CHAMBER] }
  await open('/camera')
  const error = page.getByTestId('camera-error')
  await expect(error).toContainText('Can\'t reach Chamber')
  await expect(page.getByTestId('camera-live')).toHaveCount(0)
  await expect(page.getByTestId('camera-stage-snapshot')).toHaveCount(0)
  reachable = true
  await error.getByRole('button', { name: 'Retry' }).click()
  await expect(error).toHaveCount(0)
  await expect(page.getByTestId('camera-live')).toContainText('Live')
})

test('Snapshot on the picture saves the camera\'s snapshot', async ({ page, open }) => {
  await withCameras(page, [CHAMBER])
  await open('/camera')
  await expect(page.getByTestId('camera-live')).toBeVisible()
  // The picture comes from another address, so the page opens the camera's own snapshot.
  const opened = page.context().waitForEvent('page')
  await page.getByTestId('camera-stage-snapshot').click()
  expect((await opened).url()).toBe('http://camera.e2e/chamber/snapshot')
})

test('menu in the header: Full screen (desktop) and the camera settings, as one link', async ({ page, open, isMobile }) => {
  await withCameras(page, [CHAMBER])
  await open('/camera')
  await page.getByTestId('camera-more').click()
  if (isMobile) await expect(page.getByTestId('camera-fullscreen')).toHaveCount(0)
  else await expect(page.getByTestId('camera-fullscreen')).toBeVisible()
  await expect(page.getByTestId('camera-more-settings')).toBeVisible()
  await expect(page.getByText('Add a camera')).toHaveCount(0)
  await page.getByTestId('camera-more-settings').click()
  await expect(page).toHaveURL(/\/boxwood-367a\/camera\?manage=1$/)
  await expect(page.getByTestId('camera-manage')).toBeVisible()
})

test('Timelapse is in the header when the printer records them', async ({ page, open }) => {
  await serveCameras(page)
  const printer = await usePrinter(page, PRESETS.idleHomed(), {
    components: ['database', 'file_manager', 'klippy_apis', 'machine', 'data_store', 'webcam', 'history', 'timelapse', 'authorization']
  })
  printer.state.answer['server.webcams.list'] = { webcams: [CHAMBER] }
  printer.state.answer['machine.timelapse.get_settings'] = { enabled: true }
  await open('/camera')
  await page.getByTestId('camera-timelapse').click()
  await expect(page).toHaveURL(/\/boxwood-367a\/timelapse$/)
})

test('offline: the page says the printer is unreachable and keeps the last view', async ({ page, open }) => {
  const printer = await withCameras(page, [CHAMBER])
  await open('/camera')
  await expect(page.getByTestId('camera-live')).toBeVisible()
  await page.context().setOffline(true)
  // setOffline does not close the mocked Moonraker socket (it is routed in-process, so it keeps
  // answering and the page is never quiet); drop it as the real network would, as
  // reconnect-on-online-9446.spec.ts does. The banner is app-wide (App.vue), not per-route. KAN-9769.
  await printer.offline()
  await expect(page.locator('[data-tid^="connection-"]').first()).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('camera-tile')).toBeVisible()
  await page.context().setOffline(false)
})

test.describe('KAN-12882 camera full screen', () => {
  test.use({ serviceWorkers: 'block' })

  // A fixed layer can have a box even when the browser is showing only another element.
  async function onTop (page: Page, tid: string) {
    const item = page.getByTestId(tid)
    await expect(item).toBeInViewport({ ratio: 0.99 })
    await expect.poll(() => item.evaluate(el => {
      const box = el.getBoundingClientRect()
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      return !!document.fullscreenElement?.contains(el) && el.contains(hit) && !el.closest('[inert]')
    })).toBe(true)
  }

  async function expand (page: Page) {
    await page.getByTestId('camera-stage-fullscreen').click()
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true)
    await expect.poll(() => page.getByTestId('camera-stage').evaluate(el => {
      const box = el.getBoundingClientRect()
      const bar = document.querySelector('.app-header')!.getBoundingClientRect()
      return Math.abs(box.top - bar.bottom) <= 1 && box.width >= innerWidth - 1 && box.bottom >= innerHeight - 1
    })).toBe(true)
    await onTop(page, 'camera-stage-snapshot')
    await onTop(page, 'camera-stage-fullscreen')
    if (await page.getByTestId('camera-lights').count()) await onTop(page, 'camera-lights')
    await onTop(page, 'header-stop')
    const stop = page.getByTestId('header-stop')
    await expect(stop).toHaveCount(1)
    expect(await stop.evaluate(el => {
      const { width, height } = el.getBoundingClientRect()
      return Math.min(width, height)
    })).toBeGreaterThanOrEqual(44)
    return stop
  }

  for (const mode of ['light', 'dark']) {
    test(`one press and Escape in ${mode}`, async ({ page, open, isMobile }) => {
      await page.addInitScript(mode => localStorage.setItem('muon3d.appearance', JSON.stringify({ mode })), mode)
      const printer = await withCameras(page, [CHAMBER])
      printer.state.answers['printer.emergency_stop'] = 'ok'
      await open('/camera')
      await expect(page.locator('.v-application')).toHaveClass(new RegExp(`theme--${mode}`))
      const original = page.locator('.app-header').getByTestId('header-stop')
      await expect(original).toHaveAccessibleName(/^Emergency stop .+/)
      const label = await original.getAttribute('aria-label')
      const stop = await expand(page)
      await expect(stop).toHaveAccessibleName(label!)
      // Only the already open socket answers. Count one delivery independently of parallel routes.
      printer.state.offline = true
      await page.route('**/printer/emergency_stop', route => route.abort('connectionrefused'))
      if (isMobile) await stop.tap()
      else await stop.click()
      await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
      await expect(page.getByTestId('stop-notice')).toContainText('stopped.')
      await onTop(page, 'stop-notice')
      await onTop(page, 'header-stop')
      await page.keyboard.press('Escape')
      await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
      await expect(page.getByTestId('camera-stage-fullscreen')).toHaveText('Full screen')
      await expect(original).toBeVisible()
      expect(printer.called('printer.emergency_stop')).toHaveLength(1)
    })
  }

  test('the picture still fits and the header stays live when the connection drops', async ({ page, open }) => {
    const printer = await withCameras(page, [CHAMBER])
    await open('/camera')
    await expand(page)
    await printer.offline()
    await expect(page.getByTestId('connection-reconnecting')).toBeVisible()
    await expect.poll(() => page.getByTestId('camera-stage').evaluate(el => {
      const box = el.getBoundingClientRect()
      return box.width >= innerWidth - 1 && Math.abs(box.bottom - innerHeight) <= 1
    })).toBe(true)
    await onTop(page, 'header-stop')
    await page.keyboard.press('Escape')
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  })

  test('the notice and Try again stay in the picture', async ({ page, open }) => {
    const printer = await withCameras(page, [CHAMBER])
    printer.state.dropOn['printer.emergency_stop'] = true
    await page.route('**/printer/emergency_stop', route => route.abort('connectionrefused'))
    await open('/camera')
    const stop = await expand(page)
    // Decline new sockets while the page's socket stays open.
    printer.state.offline = true
    await stop.click()
    const notice = page.getByTestId('stop-notice')
    await expect(notice).toContainText('Still trying.')
    await onTop(page, 'stop-notice')
    await expect(notice).toContainText('will not be sent later')
    await onTop(page, 'stop-try-again')
    await onTop(page, 'header-stop')
    expect(printer.called('printer.emergency_stop')).toHaveLength(1)
    printer.state.dropOn['printer.emergency_stop'] = false
    printer.state.answers['printer.emergency_stop'] = 'ok'
    await notice.getByRole('button', { name: 'Try again' }).click()
    await expect(notice).toContainText('stopped.')
    await onTop(page, 'stop-notice')
    expect(printer.called('printer.emergency_stop')).toHaveLength(2)
  })
})
