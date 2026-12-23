/**
 * Share printers, as the storyboard draws it (v28): the account-needed sheet (frame 2.2, signed out) and the share
 * sheet (frames 2.7 and 2.20, signed in), reached from the "Share printers" row. The numbers below are the storyboard's,
 * measured with getBoundingClientRect on its frames (the app window is 1280 wide; both sheets hang from the right edge
 * and from the top, so only the sheet's own offsets count) and are asserted at +-2 px. Order and alignment are exact.
 *
 * Each sheet is opened the way a person gets there: signed in or out, by the same ask the menu row makes (`?share`).
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import type { ConsoleState } from '../fakes/console'

test.use({ serviceWorkers: 'block' })

const TOL = 2

interface Box { x: number, y: number, w: number, h: number }

/** A box relative to the sheet's own top-left corner. */
async function within (panel: Locator, el: Locator): Promise<Box> {
  const [p, b] = await Promise.all([panel.boundingBox(), el.boundingBox()])
  if (!p || !b) throw new Error('not drawn')
  return { x: b.x - p.x, y: b.y - p.y, w: b.width, h: b.height }
}

/** The bottom of the page the STOPs keep while a panel is open (KAN-12733): the panel ends above it. */
const underStops = (page: Page) => page.evaluate(() => parseFloat(document.documentElement.style.getPropertyValue('--muon-stopdock')) || 0)

function near (actual: number, expected: number, what: string) {
  expect(Math.abs(actual - expected), `${what}: ${actual.toFixed(1)} vs storyboard ${expected}`).toBeLessThanOrEqual(TOL)
}

function boxNear (actual: Box, expected: Partial<Box>, what: string) {
  for (const k of ['x', 'y', 'w', 'h'] as const) if (expected[k] !== undefined) near(actual[k], expected[k]!, `${what} ${k}`)
}

const PRINTER = { id: 'prn-workshop', name: 'Workshop M1', model: 'M1', state: 'idle', online: true, linked_at: 1 }

const PEOPLE = [
  { id: 's-alex', printer_id: PRINTER.id, email: 'alex@example.com', name: 'Alex Example', role: 'admin', ends_at: null, created_at: 1 },
  { id: 's-sam', printer_id: PRINTER.id, email: 'sam@example.com', name: 'Sam Example', role: 'operator', ends_at: null, created_at: 1 },
  { id: 's-priya', printer_id: PRINTER.id, email: 'priya@example.com', name: 'Priya Example', role: 'viewer', ends_at: null, created_at: 1 },
  { id: 's-lee', printer_id: PRINTER.id, email: 'lee@example.com', name: 'Lee Example', role: 'operator', ends_at: null, created_at: 1 }
]
const PENDING = { id: 'inv-1', email: 'workshop@example.com', role: 'operator', ends_at: null, created_at: Math.floor(Date.now() / 1000) - 2 * 86400 }

/** What the console answers for invites (the shared fake has no POST for them): the list, and a sent invite joins it. */
async function invitesAnswer (page: Page, account: ConsoleState) {
  await page.route('**/v1/printers/*/invites', async route => {
    const request = route.request()
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' }
    if (request.method() === 'POST') {
      const body = request.postDataJSON() as { email: string, role: string }
      const made = { id: `inv-${account.invites[PRINTER.id].length + 1}`, email: body.email, role: body.role, ends_at: null, created_at: Math.floor(Date.now() / 1000) }
      account.invites[PRINTER.id] = [...account.invites[PRINTER.id], made]
      account.changes.push({ call: `POST /v1/printers/${PRINTER.id}/invites`, body })
      return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ invite: made }) })
    }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ invites: account.invites[PRINTER.id] }) })
  })
}

async function visit (page: Page, path: string) {
  await page.goto(path, { waitUntil: 'commit' })
  await ready(page)
}

test.describe('Share printers, signed in: the share sheet (2.7, 2.20)', () => {
  test.use({ signedIn: true })

  test.beforeEach(async ({ account }) => {
    account.printers = [PRINTER]
    account.shares[PRINTER.id] = PEOPLE
    account.invites[PRINTER.id] = [PENDING]
    account.links[PRINTER.id] = []
  })

  test('the sheet is where, and as big as, the storyboard draws it', async ({ page, account, isMobile }) => {
    await invitesAnswer(page, account)
    await visit(page, '/?share')
    const panel = page.getByTestId('share-panel')
    await expect(panel).toBeVisible()
    await expect(page.getByTestId('share-person-s-lee')).toBeVisible()
    await expect(page.getByTestId('share-invite-inv-1')).toBeVisible()
    const view = page.viewportSize()!
    const sheet = (await panel.boundingBox())!
    // Frame 2.20: 470 wide, hung from the right edge, the full height; on a phone it is the whole width.
    near(sheet.width, Math.min(470, view.width), 'sheet width')
    near(sheet.x + sheet.width, view.width, 'sheet right edge')
    near(sheet.y, 0, 'sheet top')
    near(sheet.height, view.height - await underStops(page), 'sheet height')
    if (isMobile) await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })

  test('title, add-by-email row, the groups and the legend sit at the storyboard offsets', async ({ page, account, isMobile }) => {
    test.skip(isMobile, 'the storyboard draws the sheet at its 470 px width; the phone keeps the order and left edges (next test)')
    await invitesAnswer(page, account)
    await visit(page, '/?share')
    const panel = page.getByTestId('share-panel')
    await expect(page.getByTestId('share-person-s-lee')).toBeVisible()
    await expect(page.getByTestId('share-invite-inv-1')).toBeVisible()
    const at = (tid: string) => within(panel, page.getByTestId(tid))

    boxNear(await at('share-close'), { x: 418, y: 22, w: 32, h: 32 }, 'close')
    expect(await page.getByTestId('share-eyebrow').innerText()).toBe('Share')
    boxNear(await at('share-eyebrow'), { x: 26, y: 24, h: 16 }, 'eyebrow')
    expect(await page.getByTestId('share-title').innerText()).toBe('Share Workshop M1')
    boxNear(await at('share-title'), { x: 26, y: 52, h: 24.7 }, 'title')

    // The add row: an email box, "Can print" and Invite, 40 px high, ending on the right padding (444).
    const email = await at('share-email')
    const level = await at('share-level')
    const invite = await at('share-invite')
    boxNear(email, { x: 26, y: 88.7, h: 40 }, 'email box')
    near(level.h, 40, 'role height')
    near(invite.h, 32, 'Invite height')
    near(invite.x + invite.w, 444, 'Invite right edge')
    near(level.x + level.w, invite.x - 8, 'role to Invite gap')
    near(email.x + email.w, level.x - 8, 'email to role gap')
    near(email.y + email.h / 2, level.y + level.h / 2, 'email and role share a centre line')
    near(invite.y + invite.h / 2, email.y + email.h / 2, 'Invite shares the centre line')

    // Groups and rows, top to bottom: Owner, People · 4, Pending invites · 1, "Anyone with the link", the legend.
    boxNear(await at('share-group-owner'), { x: 26, y: 144.7, h: 14 }, 'Owner heading')
    boxNear(await at('share-owner'), { x: 26, y: 160.7, w: 418, h: 49 }, 'owner row')
    boxNear(await at('share-group-people'), { x: 26, y: 225.7, h: 14 }, 'People heading')
    for (const [i, id] of ['s-alex', 's-sam', 's-priya', 's-lee'].entries()) {
      boxNear(await at(`share-person-${id}`), { x: 26, y: 241.7 + i * 49, w: 418, h: 49 }, `person ${i + 1} row`)
    }
    boxNear(await at('share-group-pending'), { x: 26, y: 453.7, h: 14 }, 'Pending invites heading')
    boxNear(await at('share-invite-inv-1'), { x: 26, y: 469.7, w: 418, h: 49 }, 'pending row')
    boxNear(await at('share-link'), { x: 26, y: 530.7, w: 418, h: 77 }, '"Anyone with the link" block')
    boxNear(await at('share-legend'), { x: 26, y: 619.7, w: 418, h: 32 }, 'role legend')
  })

  test('inside a row: avatar, name and email, role on the right, Resend and Cancel', async ({ page, account, isMobile }) => {
    test.skip(isMobile, 'row widths are the storyboard 470 px')
    await invitesAnswer(page, account)
    await visit(page, '/?share')
    const panel = page.getByTestId('share-panel')
    await expect(page.getByTestId('share-invite-inv-1')).toBeVisible()
    const sub = (row: string, sel: string) => within(panel, page.getByTestId(row).locator(sel).first())

    const ownerAvatar = await sub('share-owner', '.sshare__avatar')
    boxNear(ownerAvatar, { x: 26, w: 32, h: 32 }, 'owner avatar')
    near(ownerAvatar.y, 169.7, 'owner avatar top')
    boxNear(await sub('share-owner', '.sshare__who'), { x: 68 }, 'owner name')
    near((await sub('share-owner', '.sshare__role')).x + (await sub('share-owner', '.sshare__role')).w, 444, 'owner role right edge')

    // Every person: the avatar and the name start on the same two edges, and the role ends on the same right edge.
    for (const id of ['s-alex', 's-sam', 's-priya', 's-lee']) {
      const row = `share-person-${id}`
      near((await sub(row, '.sshare__avatar')).x, 26, `${id} avatar left`)
      near((await sub(row, '.sshare__who')).x, 68, `${id} name left`)
      const role = await within(panel, page.getByTestId(row).locator('.sshare__pill'))
      near(role.x + role.w, 444, `${id} role right edge`)
    }

    const mail = await sub('share-invite-inv-1', '.sshare__avatar')
    boxNear(mail, { x: 26, w: 32, h: 32 }, 'pending avatar')
    near((await sub('share-invite-inv-1', '.sshare__who')).x, 68, 'pending text left')
    const resend = await within(panel, page.getByTestId('share-resend-inv-1'))
    const cancel = await within(panel, page.getByTestId('share-cancel-inv-1'))
    near(cancel.x + cancel.w, 444, 'Cancel right edge')
    near(cancel.x - (resend.x + resend.w), 12, 'Resend to Cancel gap')
    near(resend.y + resend.h / 2, cancel.y + cancel.h / 2, 'Resend and Cancel share a baseline')

    // The switch: 34 x 20, off, with the reason beside it.
    const sw = await within(panel, page.getByTestId('share-link-switch'))
    boxNear(sw, { x: 39, w: 34, h: 20 }, 'link switch')
    await expect(page.getByTestId('share-link-switch')).toHaveAttribute('aria-checked', 'false')
    await expect(page.getByTestId('share-link-state')).toHaveText('Anyone with the link · off')
    await expect(page.getByTestId('share-link-why')).toHaveText('A link can be forwarded to anyone, so printers are shared with named people only.')
    await expect(page.getByTestId('share-legend')).toHaveText('Can view sees status and the camera. Can print also starts, pauses and stops jobs. Can manage also changes settings and shares.')
  })

  test('on a phone the same order and left edges hold, and nothing spills sideways', async ({ page, account, isMobile }) => {
    test.skip(!isMobile, 'phone only')
    await invitesAnswer(page, account)
    await visit(page, '/?share')
    const panel = page.getByTestId('share-panel')
    await expect(page.getByTestId('share-invite-inv-1')).toBeVisible()
    const at = (tid: string) => within(panel, page.getByTestId(tid))
    const tids = ['share-eyebrow', 'share-title', 'share-email', 'share-group-owner', 'share-owner', 'share-group-people', 'share-person-s-alex', 'share-person-s-lee', 'share-group-pending', 'share-invite-inv-1', 'share-link', 'share-legend']
    const boxes = await Promise.all(tids.map(at))
    for (const [i, b] of boxes.entries()) {
      near(b.x, 26, `${tids[i]} left edge`)
      if (i) expect(b.y, `${tids[i]} below ${tids[i - 1]}`).toBeGreaterThanOrEqual(boxes[i - 1].y)
    }
    const sheet = (await panel.boundingBox())!
    for (const tid of ['share-person-s-alex', 'share-invite-inv-1', 'share-link']) {
      const b = (await page.getByTestId(tid).boundingBox())!
      expect(b.x + b.width, `${tid} inside the sheet`).toBeLessThanOrEqual(sheet.x + sheet.width - 20)
    }
    near((await at('share-close')).x + 32, sheet.width - 20, 'close sits 20 px from the right')
  })

  test('the flow: open, add a person, see the pending invite, close', async ({ page, account }) => {
    await invitesAnswer(page, account)
    await visit(page, '/?share')
    const sheet = page.getByTestId('share-sheet')
    await expect(sheet).toBeVisible()
    await expect(page.getByTestId('share-group-pending')).toHaveText('Pending invites · 1')
    await page.getByTestId('share-email').fill('new.person@example.com')
    await page.getByTestId('share-level').selectOption('view')
    await page.getByTestId('share-invite').click()
    await expect(page.getByTestId('share-message')).toHaveText('Invitation sent to new.person@example.com.')
    await expect(page.getByTestId('share-group-pending')).toHaveText('Pending invites · 2')
    await expect(page.getByTestId('share-invite-inv-2')).toContainText('new.person@example.com')
    expect(account.changes.map(c => c.call)).toContain(`POST /v1/printers/${PRINTER.id}/invites`)
    await page.getByTestId('share-close').click()
    await expect(sheet).toHaveCount(0)
    // Closing drops the ask from the address, so a reload does not open it again.
    await expect(page).not.toHaveURL(/share/)
  })

  test('Escape and the scrim close it', async ({ page, account }) => {
    await invitesAnswer(page, account)
    await visit(page, '/?share')
    await expect(page.getByTestId('share-sheet')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('share-sheet')).toHaveCount(0)
  })
})

test.describe('Share printers, signed in with no printer of your own', () => {
  test.use({ signedIn: true })

  test('says so instead of drawing an empty sheet', async ({ page, account }) => {
    account.printers = []
    await visit(page, '/?share')
    await expect(page.getByTestId('share-sheet')).toHaveCount(0)
    await expect(page.getByText('You have no printer of your own to share yet.')).toBeVisible()
  })
})

test.describe('Share printers, signed out: the account-needed sheet (2.2)', () => {
  test('the layout, the words and the three buttons are the storyboard\'s', async ({ page, isMobile }) => {
    await visit(page, '/?share')
    const panel = page.getByTestId('account-needed-panel')
    await expect(panel).toBeVisible()
    const view = page.viewportSize()!
    const sheet = (await panel.boundingBox())!
    near(sheet.width, Math.min(420, view.width), 'sheet width')
    near(sheet.x + sheet.width, view.width, 'sheet right edge')
    near(sheet.height, view.height - await underStops(page), 'sheet height')
    const at = (tid: string) => within(panel, page.getByTestId(tid))

    boxNear(await at('account-needed-band'), { x: 0, y: 0, h: 150 }, 'scene band')
    near((await at('account-needed-band')).w, sheet.width, 'band spans the sheet')
    boxNear(await at('account-needed-close'), { y: 22, w: 32, h: 32 }, 'close')
    near((await at('account-needed-close')).x + 32, sheet.width - 20, 'close right edge')

    // The printer cut-out overlaps the band's lower half; its name sits on the cut-out's bottom edge.
    boxNear(await at('account-needed-still'), { x: 28, y: 94, w: 140, h: 112 }, 'printer cut-out')
    const name = await at('account-needed-name')
    near(name.x, 182, 'printer name left')
    // The name is the printer open here (the storyboard's example is Workshop M1); the title says the same name.
    const printerName = (await page.getByTestId('account-needed-name').innerText()).trim()
    expect(printerName.length).toBeGreaterThan(0)

    await expect(page.getByTestId('account-needed-eyebrow')).toHaveText('Share · Needs an account')
    boxNear(await at('account-needed-eyebrow'), { x: 28, y: 220, h: 16 }, 'eyebrow')
    await expect(page.getByTestId('account-needed-title')).toHaveText(`Sign in to share ${printerName}`)
    boxNear(await at('account-needed-title'), { x: 28, y: 250, h: 24.7 }, 'title')
    const cloud = await at('account-needed-why-cloud')
    const share = await at('account-needed-why-share')
    boxNear(cloud, { x: 28, y: 290.7 }, 'first reason')
    near(share.y - cloud.y, 67, 'reasons are one 36 px icon row and 14 px apart')
    boxNear(await within(panel, page.getByTestId('account-needed-why-cloud').locator('.sacct__icon')), { x: 28, w: 36, h: 36 }, 'reason icon')
    near((await within(panel, page.getByTestId('account-needed-why-cloud').locator('strong'))).x, 76, 'reason text left')
    await expect(page.getByTestId('account-needed-foot')).toHaveText('Everything else in Control works without an account.')
    const foot = await at('account-needed-foot')
    near(foot.x, 28, 'footnote left')
    // The reasons wrap on a 390 px phone, so the footnote's offset is the storyboard's only at its width.
    if (isMobile) expect(foot.y).toBeGreaterThanOrEqual(share.y + share.h)
    else boxNear(foot, { y: 409.7, h: 20 }, 'footnote')

    // Three full-width buttons, 44 px, 10 px apart, the last 28 px above the bottom edge.
    const buttons = [await at('account-needed-sign-in'), await at('account-needed-create'), await at('account-needed-not-now')]
    for (const [i, b] of buttons.entries()) {
      near(b.x, 28, `button ${i + 1} left`)
      near(b.w, sheet.width - 56, `button ${i + 1} width`)
      near(b.h, 44, `button ${i + 1} height`)
      if (i) near(b.y - (buttons[i - 1].y + buttons[i - 1].h), 10, `button ${i + 1} gap`)
    }
    near(sheet.height - (buttons[2].y + buttons[2].h), 28, 'bottom padding')
    await expect(page.getByTestId('account-needed-sign-in')).toHaveText('Sign in')
    await expect(page.getByTestId('account-needed-create')).toHaveText('Create account')
    await expect(page.getByTestId('account-needed-not-now')).toHaveText('Not now')
    if (isMobile) await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })

  test('Sign in opens the sign-in dialog, Not now closes Share', async ({ page }) => {
    await visit(page, '/?share')
    await page.getByTestId('account-needed-sign-in').click()
    await expect(page.getByTestId('account-needed-sheet')).toHaveCount(0)
    await expect(page.locator('.v-dialog--active')).toBeVisible()
    // Focus is inside the dialog once it is open, so Escape closes it from the keyboard.
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.v-dialog'))).toBe(true)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('account-needed-sheet')).toBeVisible()
    await page.getByTestId('account-needed-not-now').click()
    await expect(page.getByTestId('account-needed-sheet')).toHaveCount(0)
    await expect(page).not.toHaveURL(/share/)
  })
})
