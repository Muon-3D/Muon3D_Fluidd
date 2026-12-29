/**
 * A Library model's "Slice" link opens that model in Control's slicer (KAN-13173). The link holds ids only: the page
 * fetches the file itself, a public one without a sign-in, the person's own with theirs. The slicer is a stub at
 * /slicer/embed.html that says hello as the real one does and shows what it was sent.
 */
import { createHash } from 'node:crypto'
import type { Page, Route } from '@playwright/test'
import { test, expect } from '../fixtures'
import { signIn } from '../fakes/console'
import { SLICER } from './slicer-fixture'

const MODEL = '11111111-1111-4111-8111-111111111111'
const FILE = '22222222-2222-4222-8222-222222222222'
const STL = 'solid hook\nfacet normal 0 0 1\nendsolid hook\n'

const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': '*' }
const file = { id: FILE, name: 'hook.stl', role: 'model', format: 'stl', encoding: 'identity', size_bytes: STL.length, sha256: createHash('sha256').update(STL).digest('hex') }

test.beforeEach(async ({ page }, info) => {
  await page.setViewportSize(info.project.name === 'phone' ? { width: 390, height: 844 } : { width: 1280, height: 900 })
  const printerWrites: string[] = []
  page.on('request', request => {
    if (/\/(printer\/print\/start|server\/files\/upload|server\/job_queue\/job)/.test(request.url()) && request.method() === 'POST') printerWrites.push(request.url())
  })
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    if (/printer\.print\.start|server\.job_queue\.post_job|START_PRINT/.test(String(payload))) printerWrites.push('start')
  }))
  await page.route('**/slicer/embed.html*', route => route.fulfill({ status: 200, contentType: 'text/html', body: SLICER }))
  expectNoPrint.set(page, printerWrites)
})
const expectNoPrint = new WeakMap<Page, string[]>()
test.afterEach(async ({ page }) => { expect(expectNoPrint.get(page)).toEqual([]) })

async function serve (page: Page, restricted = false) {
  const asked: { url: string, authorization?: string }[] = []
  await page.route(`**/models/v1/public/publications/${MODEL}`, route => route.fulfill({
    headers,
    json: {
      id: MODEL,
      share_id: MODEL,
      slug: 'hook',
      title: 'Hook',
      version: 1,
      files: [file]
    }
  }))
  await page.route(`**/models/v1/shares/${MODEL}/files/${FILE}`, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    asked.push({ url: route.request().url(), authorization: route.request().headers().authorization })
    if (restricted && !route.request().headers().authorization) return route.fulfill({ status: 401, headers })
    return route.fulfill({ status: 200, headers, contentType: 'application/octet-stream', body: STL })
  })
  return asked
}
const frame = (page: Page) => page.frameLocator('iframe[src*="slicer/embed.html"]')

test('a public model opens in the slicer without a sign-in, once', async ({ page, open }) => {
  const asked = await serve(page)
  await open(`/slice?publication=${MODEL}&version=1`)
  await expect(frame(page).locator('#received')).toHaveText('Hook.stl solid hook')
  await expect(page).not.toHaveURL(/publication=/)
  expect(asked).toHaveLength(1)
  expect(asked[0].authorization).toBeUndefined()
  await page.waitForFunction(() => performance.getEntriesByName('library-model-frame').length > 0)
  const probe = await page.evaluate(() => ({ width: innerWidth, navigationToSecondFrameMs: performance.getEntriesByName('library-model-frame')[0].startTime }))
  await test.info().attach('Library handoff probe', { body: JSON.stringify(probe), contentType: 'application/json' })
  await page.reload()
  await expect(frame(page).locator('#state')).toHaveText('welcomed')
  await expect(frame(page).locator('#received')).toHaveText('')
  expect(asked).toHaveLength(1)
})

test('a model of the person\'s own waits for their sign-in, and the link stays', async ({ page, open }) => {
  await serve(page)
  await open(`/slice?library=${MODEL}&version=1`)
  await expect(frame(page).locator('#state')).toHaveText('welcomed')
  await expect(page.getByTestId('library-link-sign-in')).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`library=${MODEL}`))
  await expect(frame(page).locator('#received')).toHaveText('')
})

test('a share that requires an account resumes after sign-in', async ({ page, open }) => {
  const requests = await serve(page, true)
  await open(`/slice?publication=${MODEL}&version=1&file=${FILE}`)
  await expect(page.getByTestId('library-link-sign-in')).toBeVisible()
  expect(requests).toHaveLength(1)
  expect(requests[0].authorization).toBeUndefined()
  await signIn(page)
  await page.reload()
  await expect(frame(page).locator('#received')).toHaveText('Hook.stl solid hook')
  expect(requests.filter(req => !!req.authorization)).toHaveLength(1)
  expect(requests.every(req => !new URL(req.url).search)).toBe(true)
  await expect(page).not.toHaveURL(/publication=|version=|file=/)
})

async function own (page: Page, id: string, kind: 'design' | 'slice' | 'upload') {
  const data = kind === 'upload' ? STL : 'PK project'
  const format = kind === 'upload' ? 'stl' : '3mf'
  const facts = { format, encoding: 'identity', size_bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') }
  const item = { id, state: 'ready', origin: kind, name: 'Clip', version: kind === 'upload' ? null : 3, ...facts }
  const writes: string[] = []
  const respond = (route: Route, json: object) => route.fulfill({ headers, json })
  await page.route('**/models/v1/**', async route => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    const path = new URL(req.url()).pathname.split('/models/v1/')[1]
    if (path === 'prints' || path.startsWith('items/sliced/') || path.startsWith(`items/${id}`)) {
      expect(req.headers().authorization).toBeTruthy()
      if (req.method() === 'POST') writes.push(path)
      if (path === `items/${id}`) return respond(route, item)
      if (path === `items/${id}/versions` && req.method() === 'GET') {
        return respond(route, {
          versions: [{ number: 1, state: 'ready', origin: kind, files: [{ id: 'cover', role: 'cover', format: 'png' }, { role: 'project', id: 'mesh', ...facts }] }]
        })
      }
      if (path === `items/${id}/files/mesh/content-url` || path === `items/${id}/content-url`) {
        return respond(route, { method: 'GET', url: '/v1/fixture-model', needs_auth: true })
      }
      if (path === 'prints' || path === 'items/sliced/versions/1/complete') {
        if (path === 'prints') expect(req.postDataJSON()).toMatchObject({ name: 'Clip', source_item: id })
        return respond(route, { item: { ...item, id: 'sliced', origin: 'slice', version: 1 }, version: { number: 1, created_at: new Date().toISOString() }, uploads: [] })
      }
    }
    if (path === 'fixture-model') return route.fulfill({ headers, contentType: 'application/octet-stream', body: data })
    return route.fallback()
  })
  return writes
}

test('the personal upload opens with its own name after sign-in', async ({ page, open }) => {
  await own(page, MODEL, 'upload')
  await open(`/slice?library=${MODEL}`)
  await expect(page.getByTestId('library-link-sign-in')).toBeVisible()
  await signIn(page)
  await page.reload()
  await expect(frame(page).locator('#received')).toHaveText('Clip.stl solid hook')
  await expect(page).not.toHaveURL(/library=/)
})

test.describe('saved versions', () => {
  test.use({ signedIn: true })

  test('an existing sliced item opens at the pinned project version', async ({ page, open }) => {
    const writes = await own(page, MODEL, 'slice')
    await open(`/slice?library=${MODEL}&version=1`)
    await expect(frame(page).locator('#received')).toHaveText('Clip v1 PK project')
    expect(writes).toEqual([])
  })

  test('an older design opens with its name and a save creates a separate print', async ({ page, open }) => {
    const writes = await own(page, 'design', 'design')
    await open('/slice?library=design&version=1')
    await expect(frame(page).locator('#received')).toHaveText('Clip.3mf PK project')
    expect(writes).toEqual([])
    await frame(page).locator('#save').click()
    await expect(frame(page).locator('#saved')).toHaveText('sliced')
    expect(writes).toEqual(['prints', 'items/sliced/versions/1/complete'])
  })
})

for (const [problem, message] of [
  ['gone', 'no longer available'],
  ['denied', 'permission'],
  ['large', 'too large'],
  ['oversent', 'too large'],
  ['cover', 'STL, OBJ and 3MF'],
  ['invalid', 'invalid']
] as const) {
  test(`${problem} model has one explanation and a way back`, async ({ page, open }) => {
    const requests = await serve(page)
    const calls: string[] = []
    await page.route(`**/models/v1/public/publications/${MODEL}`, route => {
      calls.push('listing')
      if (problem === 'gone' || problem === 'denied') return route.fulfill({ headers, status: problem === 'gone' ? 404 : 403 })
      const role = problem === 'cover' ? 'cover' : 'model'
      const size_bytes = problem === 'oversent' ? 1 : problem === 'large' ? 600 * 1024 * 1024 : STL.length
      return route.fulfill({ headers, json: { title: 'Hook', version: 1, files: [{ ...file, role, size_bytes }] } })
    })
    await open(`/slice?publication=${MODEL}${problem === 'invalid' ? '&file=..%2Fother' : ''}`)
    await expect(page.getByTestId('library-link-error')).toContainText(message)
    expect(calls).toHaveLength(problem === 'invalid' ? 0 : 1)
    expect(requests).toHaveLength(problem === 'oversent' ? 1 : 0)
    await expect(frame(page).locator('#received')).toHaveText('')
    await expect(page.getByTestId('library-link-sign-in')).toHaveCount(0)
    const box = await page.getByTestId('library-link').boundingBox()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    await page.getByTestId('library-link-back').click()
    await expect(page).toHaveURL(/\/library(?:\?|$)/)
  })
}

test('a second link waits for a choice and keeping the plate leaves it intact', async ({ page, open }) => {
  const requests = await serve(page)
  await open(`/slice?publication=${MODEL}`)
  const received = frame(page).locator('#received')
  await expect(received).toHaveText('Hook.stl solid hook')
  await expect(page).not.toHaveURL(/publication=/)
  for (const choice of ['dismiss', 'accept']) {
    await page.evaluate(id => {
      history.pushState({}, '', location.pathname + '?publication=' + id + '&version=1')
      dispatchEvent(new PopStateEvent('popstate'))
    }, MODEL)
    await expect(page.getByTestId('library-link-accept')).toBeVisible()
    expect(requests).toHaveLength(1)
    await page.getByTestId(`library-link-${choice}`).click()
    await expect(page).not.toHaveURL(/publication=/)
    await expect(received).toHaveText(choice === 'accept' ? 'Hook.stl solid hook|Hook.stl solid hook' : 'Hook.stl solid hook')
  }
  expect(requests).toHaveLength(2)
})
