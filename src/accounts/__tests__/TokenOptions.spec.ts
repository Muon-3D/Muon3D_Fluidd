import { describe, expect, it, vi } from 'vitest'
import * as api from '../services/account-api'
import { TOKEN_PERMISSIONS } from '../services/token-axes'
import AccountTokensPage from '../views/account/AccountTokensPage.vue'
import { memberPage, memberState, problem } from './member-fixture'
import { button } from './sign-in-fixture'

function full () {
  const state = memberState()
  state.tokenOptions = {
    allow_no_expiry: true,
    grantable_permissions: [
      'printers:read', 'printers:control', 'printers:share',
      'files:read', 'files:write', 'library:read', 'library:publish', 'account:read'
    ]
  }
  return state
}

const tid = (value: string) => `[data-tid="tokens-${value}"]`

async function createPage (state = full()) {
  const result = await memberPage(AccountTokensPage, state)
  const { page, settle } = result
  await page.get(tid('make')).trigger('click')
  await settle()
  await page.get(tid('name')).setValue('Test tool')
  return {
    ...result,
    input: (key: string) => page.get(tid(key)),
    checked: (key: string) => (page.get(tid(key)).element as HTMLInputElement).checked,
    submit: async () => {
      await page.get('form').trigger('submit')
      await settle()
      const puts = result.calls('/v1/tokens').filter(init => init.method === 'POST')
      expect(puts).toHaveLength(1)
      return JSON.parse(String(puts[0].body))
    }
  }
}

describe('Token options (6.7′)', () => {
  it('labels each group, shows selected permissions and announces changes inside the sheet', async () => {
    const { page, input } = await createPage()
    const sheet = page.get('[role="dialog"]')
    expect(sheet.get('.a-sheet__title').text()).toBe('Create a token')
    expect(sheet.get('.tok-intro').text()).toContain('only once')
    expect(sheet.findAll('.tok-permissions [role="group"]').length).toBe(4)
    expect(input('summary').attributes('aria-live')).toBe('polite')
    expect(sheet.get('[aria-label="Files"]').get('.tok-selected').text()).toBe('1 of 2')
    await input('perm-files:write').setChecked(true)
    expect(sheet.get('[aria-label="Files"]').get('.tok-selected').text()).toBe('2 of 2')
    expect(sheet.get('.a-sheet__footer').text()).toContain('2 permissions')
    expect(sheet.get('.tok-confirm').text()).toContain('fresh two-step code')
    expect(input('create').attributes('form')).toBe(input('form').attributes('id'))
  })

  it('withholds the create action and invitation when token listing is unavailable', async () => {
    const { page, calls } = await memberPage(AccountTokensPage, memberState(), path => {
      if (path === '/v1/tokens') return problem(404, 'unavailable')
    })
    expect(calls('/v1/tokens')).toHaveLength(1)
    expect(page.find(tid('make')).exists()).toBe(false)
    expect(page.text()).not.toContain('Create one')
    expect(page.find('[role="alert"]').exists()).toBe(false)
  })

  it('keeps the three current choices and a bounded lifetime without advertised options', async () => {
    const { page, input, checked, submit } = await createPage(memberState())
    expect(page.findAll('[data-tid^="tokens-perm-"]')).toHaveLength(3)
    expect(page.text()).not.toContain('No expiry')
    expect(page.text()).not.toContain('requires an end date')
    expect(page.findAll('.tok-permissions b').wrappers.map(node => node.text())).toEqual(['Files', 'Account'])
    await input('app-slicer').setChecked(true)
    expect(page.find(tid('perm-printers:read')).exists()).toBe(false)
    expect(page.text()).not.toContain('Unavailable')
    expect(checked('perm-files:write')).toBe(true)
    expect(await submit()).toMatchObject({ expires_in_days: 90, permissions: ['files:write'] })
  })

  it('preselects only the two Slicer permissions, with labels, then honours edits', async () => {
    const { page, input, checked, submit } = await createPage()
    expect(TOKEN_PERMISSIONS).toHaveLength(8)
    expect(page.findAll('[data-tid^="tokens-perm-"]')).toHaveLength(8)
    await input('app-slicer').setChecked(true)
    expect(checked('app-cli')).toBe(true)
    expect(checked('perm-printers:read')).toBe(true)
    expect(checked('perm-files:write')).toBe(true)
    expect(checked('perm-files:read')).toBe(false)
    expect(page.findAll(tid('from')).wrappers.map(w => w.text())).toEqual(['from Slicer', 'from Slicer'])
    expect(input('summary').text()).toBe('Works in Slicer and CLI or script · can read printers and write files')
    expect(page.text()).toContain('fresh two-step code')
    await input('perm-files:write').setChecked(false)
    await input('perm-account:read').setChecked(true)
    await input('app-library').setChecked(true)
    expect(checked('perm-library:read')).toBe(true)
    expect(checked('perm-library:publish')).toBe(false)
    await input('app-library').setChecked(false)
    expect(checked('perm-library:read')).toBe(false)
    expect(checked('perm-files:write')).toBe(false)
    expect(checked('perm-account:read')).toBe(true)
    expect(page.text()).not.toContain('fresh two-step code')
    expect(await submit()).toEqual({
      name: 'Test tool', apps: ['cli', 'slicer'], permissions: ['printers:read', 'account:read'], expires_in_days: 90
    })
  })

  it('keeps shared suggestions while another selected app still needs them', async () => {
    const { input, checked, page } = await createPage()
    await input('app-control').setChecked(true)
    expect(checked('perm-printers:control')).toBe(false)
    await input('app-app').setChecked(true)
    await input('app-control').setChecked(false)
    expect(checked('perm-printers:read')).toBe(true)
    expect(page.get(tid('from')).text()).toBe('from Muon3D app')
    await input('perm-printers:read').setChecked(false)
    await input('app-control').setChecked(true)
    expect(checked('perm-printers:read')).toBe(false)
    expect(input('create').attributes('aria-disabled')).toBe('true')
  })

  it('requires a visible warning and sends no end date only when available', async () => {
    const { page, input, submit } = await createPage()
    await button(page, 'No expiry').trigger('click')
    expect(input('expiry-warning').attributes('role')).toBe('alert')
    expect(input('expiry-warning').text()).toContain('until you revoke it')
    expect(page.text()).not.toContain('We email you')
    await button(page, '7 days').trigger('click')
    expect(page.find(tid('expiry-warning')).exists()).toBe(false)
    await button(page, 'No expiry').trigger('click')
    expect((await submit()).expires_in_days).toBeNull()
    expect(input('fresh').text()).toContain('No expiry')
  })

  it('respects an empty list and ignores unknown options', async () => {
    const state = full()
    state.tokenOptions!.grantable_permissions = ['future']
    const { page, calls } = await memberPage(AccountTokensPage, state)
    expect(page.findAll('[data-tid^="tokens-perm-"]')).toHaveLength(0)
    expect(page.find(tid('make')).exists()).toBe(false)
    expect(page.find('form').exists()).toBe(false)
    expect(page.text()).not.toContain('Create one')
    expect(calls('/v1/tokens').filter(req => req.method === 'POST')).toHaveLength(0)
  })

  it('keeps the selected printer boundary for printer actions and sharing', async () => {
    const state = full()
    state.printers = [{ id: 'a', name: 'Printer A' }, { id: 'b', name: 'Printer B' }]
    const { input, submit, page } = await createPage(state)
    await input('printers-some').setChecked(true)
    await input('printer-b').setChecked(true)
    await input('perm-printers:share').setChecked(true)
    expect(page.text()).toContain('fresh two-step code')
    await input('perm-printers:control').setChecked(true)
    expect(input('printers-some').exists()).toBe(true)
    expect((await submit()).printer_ids).toEqual(['b'])
  })
})

describe('Token replacement (6.7″ and 6.7‴)', () => {
  it.each([24, 0, 4])('keeps the chosen %i hour grace period and the token details', async hours => {
    const state = memberState()
    const now = Math.floor(Date.now() / 1000)
    state.tokenNow = now
    const row = {
      id: 'a',
      name: 'Tool',
      prefix: 'demo',
      last4: '•••A',
      status: 'active',
      created_at: now - 320,
      last_used_at: null,
      expires_at: now + 300000,
      apps: ['cli'],
      permissions: ['files:read']
    }
    state.tokens = [{ ...row }]
    const { page, calls, settle } = await memberPage(AccountTokensPage, state)
    await page.get('[data-tid="token-rotate-a"]').trigger('click')
    const preset = page.get(tid('grace-day'))
    expect((preset.element as HTMLInputElement).checked).toBe(true)
    expect(page.get('[role="dialog"]').text()).toContain('tomorrow')
    if (!hours) await page.get(tid('grace-now')).setChecked(true)
    if (hours === 4) {
      await page.get('details summary').trigger('click')
      await page.get(tid('grace')).setValue(String(hours))
      expect((preset.element as HTMLInputElement).checked).toBe(false)
    }
    await page.get(tid('rotate-confirm')).trigger('click')
    await settle()
    const call = calls('/v1/tokens/a/rotate')
    expect(call).toHaveLength(1)
    expect(call[0].method).toBe('POST')
    expect(JSON.parse(String(call[0].body))).toEqual({ grace_hours: hours })
    expect(page.get(tid('fresh')).text()).toContain('Copy')
    expect(page.get(tid('fresh')).text()).toContain('Rotate')
    expect(page.get(tid('old-secret')).text()).toContain(hours ? 'Works until' : 'Stopped')
    await page.get(tid('done')).trigger('click')
    expect(page.find(tid('secret')).exists()).toBe(false)
    expect(state.tokens[0]).toMatchObject({ name: row.name, apps: row.apps, permissions: row.permissions, expires_at: row.expires_at })
    expect(state.tokens[0].last4).not.toBe(row.last4)
    expect(state.tokens[0]).not.toHaveProperty('token')
    expect(state.events[0]).toMatchObject({ kind: 'token_rotated', detail: { name: row.name } })
  })

  it('keeps the one-time value out of the list, activity and subsequent removal', async () => {
    const { page, input, state, submit, settle } = await createPage()
    await submit()
    expect(state.events[0]).toMatchObject({ kind: 'token_created' })
    const shown = input('secret').text()
    await input('done').trigger('click')
    expect(page.text()).not.toContain(shown)
    expect(JSON.stringify(state.tokens)).not.toContain(shown)
    expect(state.tokens[0]).not.toHaveProperty('reauth')
    await page.get('[data-tid^="token-revoke-"]').trigger('click')
    expect(state.tokens).toHaveLength(1)
    await input('revoke-confirm').trigger('click')
    await settle()
    expect(state.tokens).toHaveLength(0)
    expect(state.events[0]).toMatchObject({ kind: 'token_revoked' })
    expect(JSON.stringify(state.events)).not.toContain(shown)
  })
})

describe('One-time token display during session renewal', () => {
  it.each(['create', 'rotate', 'printers'])('defers a 401 from %s until acknowledgement', async source => {
    const redirect = vi.spyOn(api, 'redirectToSignIn').mockReturnValue(true)
    const expired = new api.ApiProblem({
      status: 401, code: 'login_required', title: '', detail: '', ext: {}, request_id: null, retryAfterS: null
    })
    const { page, submit, settle, context, input } = await createPage()
    if (source === 'create') vi.spyOn(api.accountsApi, 'tokens').mockRejectedValueOnce(expired)
    if (source === 'rotate') {
      // Create one first so there is a row to rotate.
      await submit()
      await input('done').trigger('click')
      await page.get('[data-tid^="token-rotate-"]').trigger('click')
      vi.spyOn(api.accountsApi, 'tokens').mockRejectedValueOnce(expired)
      await input('rotate-confirm').trigger('click')
      await settle()
    } else {
      await submit()
      if (source === 'printers') {
        vi.spyOn(api.accountsApi, 'printers').mockRejectedValueOnce(expired)
        await context.refreshPrinters()
      }
    }
    expect(redirect).not.toHaveBeenCalled()
    expect(context.firstLoadError.value).toBeNull()
    const shown = input('secret').text()
    expect(shown.length).toBeGreaterThan(0)
    await page.get('.a-sheet-scrim').trigger('keydown.esc')
    await settle()
    expect(input('secret').text()).toBe(shown)
    expect(redirect).not.toHaveBeenCalled()
    if (source === 'rotate') {
      await input('close-anyway').trigger('click')
    } else {
      await input('keep-open').trigger('click')
      await input('done').trigger('click')
    }
    await settle()
    expect(page.html()).not.toContain(shown)
    expect(redirect).toHaveBeenCalledTimes(1)
  })
})
