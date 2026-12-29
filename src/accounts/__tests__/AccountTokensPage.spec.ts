import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { computed, defineComponent, h, provide, ref } from 'vue'
import { ACCOUNT_PAGE_KEY, type AccountPageState } from '../views/account/page-state'
import AccountTokensPage from '../views/account/AccountTokensPage.vue'
import type { AccountToken, CreatedAccountToken } from '../services/account-api'

const SECRET = 'mpat_SECRETSECRETSECRETSECRETSECRETSECRETSECRET1'

const api = vi.hoisted(() => ({
  tokens: vi.fn(),
  createToken: vi.fn(),
  rotateToken: vi.fn(),
  revokeToken: vi.fn()
}))

vi.mock('../services/account-api', async importOriginal => {
  const actual = await importOriginal<typeof import('../services/account-api')>()
  return { ...actual, accountsApi: { ...actual.accountsApi, ...api } }
})

function token (over: Partial<AccountToken> = {}): AccountToken {
  return {
    id: 't1',
    name: 'ci-laptop',
    prefix: 'mpat_Ab3',
    last4: 'wxyz',
    scope: 'permissions',
    apps: ['cli'],
    permissions: ['printers:read'],
    expires_at: Math.floor(Date.now() / 1000) + 40 * 86_400,
    created_at: 1_790_000_000,
    last_used_at: null,
    status: 'active',
    ...over
  }
}

function ctx (withReauth?: AccountPageState['withReauth'], printers: Array<{ id: string, name: string }> = []): AccountPageState {
  return {
    me: ref(null),
    printers: ref(printers),
    printersLoaded: ref(true),
    loading: ref(false),
    online: ref(true),
    writesDisabled: computed(() => false),
    deleting: computed(() => false),
    firstLoadError: ref(null),
    reloadKey: ref(0),
    reauth: ref({ open: false, needsCode: false, reason: '' }),
    reportFirstLoadError: vi.fn(),
    retry: vi.fn(),
    refreshMe: vi.fn(async () => {}),
    refreshPrinters: vi.fn(async () => {}),
    withReauth: withReauth ?? (vi.fn(async fn => fn({})) as AccountPageState['withReauth']),
    submitReauth: vi.fn(),
    cancelReauth: vi.fn()
  }
}

const mounted: Array<{ destroy: () => void }> = []

async function mountPage (state = ctx()) {
  const Host = defineComponent({
    setup () {
      provide(ACCOUNT_PAGE_KEY, state)
      return () => h(AccountTokensPage as ComponentOptions<Vue>)
    }
  })
  const w = mount(Host as unknown as ComponentOptions<Vue>, { attachTo: document.body })
  mounted.push(w)
  await settle()
  return w
}

const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)) }
const tid = (id: string) => `[data-tid="${id}"]`

async function startMaking (w: ReturnType<typeof mount>) {
  await w.find(tid('tokens-make')).trigger('click')
  await w.find(tid('tokens-name')).setValue('ci-laptop')
}

describe('API & tokens page', () => {
  beforeEach(() => {
    api.tokens.mockResolvedValue({ tokens: [token()], limit: 25 })
    api.createToken.mockResolvedValue({ ...token(), token: SECRET } as CreatedAccountToken)
    api.revokeToken.mockResolvedValue({ id: 't1', revoked: true })
    api.rotateToken.mockResolvedValue({ ...token(), token: SECRET, grace_until: Math.floor(Date.now() / 1000) + 86_400 } as CreatedAccountToken)
  })
  afterEach(() => {
    vi.useRealTimers()
    mounted.splice(0).forEach(w => w.destroy()) // each page takes its beforeunload guard with it
    vi.clearAllMocks()
    document.body.innerHTML = ''
  })

  it('puts the token count beside the note with an info icon and shows the rotation arrow', async () => {
    const w = await mountPage()
    const card = w.get('.tok-info')
    expect(card.classes()).toContain('a-card')
    expect(card.classes()).not.toContain('a-card--muted')
    expect(card.get('svg.a-icon circle').exists()).toBe(true)
    expect(card.get('p').text()).toContain('See token changes')
    expect(card.get(tid('tokens-count')).element.previousElementSibling?.tagName).toBe('P')
    expect(w.get(tid('token-rotate-t1')).get('svg').findAll('path')).toHaveLength(2)
    expect(w.get(tid('token-rotate-t1')).text()).toBe('Rotate')
  })

  it('lists tokens without any secret', async () => {
    const w = await mountPage()
    const row = w.find(tid('token-row'))
    expect(row.text()).toContain('ci-laptop')
    expect(row.text()).toContain('mpat_…wxyz')
    expect(row.text()).toContain('Never used')
    expect(row.text()).toContain('In 40 days')
    expect(w.find(tid('tokens-count')).text()).toBe('1 of 25 tokens.')
    expect(w.html()).not.toContain(SECRET)
  })

  it('shows the creation day, last use and expiry without disclosing more of the token', async () => {
    const today = new Date()
    const created = new Date(today.getFullYear(), 0, 8, 12).getTime() / 1000
    const recent = Math.floor(Date.now() / 1000) - 240
    api.tokens.mockResolvedValue({
      tokens: [token({
        created_at: created,
        last_used_at: recent,
        last_used_place: 'Region A',
        last_used_client: 'Script',
        expires_at: recent + 86400 * 5,
        last4: 'extra-wxyz'
      })]
    })
    const w = await mountPage()
    const row = w.get(tid('token-row'))
    expect(row.get('[data-label="Created"]').text()).toBe('8 Jan')
    expect(row.get('[data-label="Last used"]').text()).toContain('4 min ago')
    expect(row.get('[data-label="Last used"]').text()).toContain('Region A · Script')
    expect(row.get('[data-label="Expires"]').text()).toContain('In 5 days')
    expect(row.get('[data-label="Expires"] .tok-soon').exists()).toBe(true)
    expect(row.get('[data-label="Expires"] small').text()).toMatch(/\d{1,2} [A-Za-z]+ \d{4}/)
    expect(row.text()).toContain('Certain permissions')
    expect(row.text()).toContain('mpat_…wxyz')
    expect(row.html()).not.toContain('extra-')
  })

  it('shows only reported details, labels app limits and flags tokens with no expiry', async () => {
    api.tokens.mockResolvedValue({
      tokens: [
        token({ apps: ['slicer'], permissions: [], scope: 'apps', last_used_at: 1234, last_used_client: 'Tool' }),
        token({ id: 't2', scope: 'everything', expires_at: null, last_used_at: null, last_used_place: 'Region B' })
      ]
    })
    const w = await mountPage()
    const rows = w.findAll(tid('token-row'))
    expect(rows.at(0).text()).toContain('Certain apps')
    expect(rows.at(0).text()).toContain('Slicer')
    expect(rows.at(0).get('[data-label="Last used"] small').text()).toBe('Tool')
    expect(rows.at(1).text()).toContain('Everything')
    expect(rows.at(1).get('[data-label="Expires"] .tok-soon').text()).toBe('No expiry')
    expect(rows.at(1).get('[data-label="Last used"]').text()).toBe('Never used')
    expect(w.text()).not.toContain('Region B')
    expect(w.text()).not.toContain('Invalid Date')
    expect(w.get('a[href="/account/apps"]').text()).toBe('Connected apps')
    expect(w.get('a[href="/account"]').text()).toBe('Recent activity')
  })

  it('says there are none yet', async () => {
    api.tokens.mockResolvedValue({ tokens: [], limit: 25 })
    const w = await mountPage()
    expect(w.text()).toContain('No tokens yet')
  })

  it('makes a token with the chosen apps, permissions and days', async () => {
    const w = await mountPage()
    await startMaking(w)
    expect(w.find(tid('tokens-summary')).text()).toBe('Works in CLI or script · can read files')
    await w.find('form').trigger('submit')
    await settle()
    expect(api.createToken).toHaveBeenCalledTimes(1)
    expect(api.createToken.mock.calls[0][0]).toEqual({ name: 'ci-laptop', expires_in_days: 90, apps: ['cli'], permissions: ['files:read'] })
  })

  it('sends the second factor with the make call when the console asks for it', async () => {
    const withReauth = vi.fn(async (fn: (r: object) => Promise<unknown>) => fn({ password: 'pw', code: '123456' }))
    const w = await mountPage(ctx(withReauth as never))
    await startMaking(w)
    await w.find(tid('tokens-perm-files:write')).setChecked(true)
    await w.find('form').trigger('submit')
    await settle()
    expect(w.find(tid('tokens-form')).exists() || w.find(tid('tokens-fresh')).exists()).toBe(true)
    expect(api.createToken.mock.calls[0][1]).toEqual({ password: 'pw', code: '123456' })
  })

  describe('the token, shown once', () => {
    async function made () {
      const w = await mountPage()
      await startMaking(w)
      await w.find('form').trigger('submit')
      await settle()
      return w
    }

    it('shows the secret in a read-only block, not a text box, with what it can use and how to try it', async () => {
      const w = await made()
      const secret = w.find(tid('tokens-secret'))
      expect(secret.element.tagName).toBe('CODE')
      expect(secret.text()).toBe(SECRET)
      expect(w.find(tid('tokens-fresh')).find('input').exists()).toBe(false)
      expect(w.find(tid('tokens-fresh')).text()).toContain("If you lose it, it can't be shown again.")
      expect(w.find(tid('tokens-try')).text()).toContain('/v1/printers')
      expect(w.text()).toContain('Listed from now on as mpat_…wxyz')
    })

    it('copies, says so for 2 s, and on a clipboard failure selects the text and says what to press', async () => {
      const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('no'))
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
      const w = await made()
      vi.useFakeTimers()
      try {
        await w.find(tid('tokens-copy')).trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        expect(writeText).toHaveBeenCalledWith(SECRET)
        expect(w.find(tid('tokens-copy-status')).text()).toBe('Token copied')
        await vi.advanceTimersByTimeAsync(2000)
        expect(w.find(tid('tokens-copy-status')).exists()).toBe(false)
        await w.find(tid('tokens-copy')).trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        expect(w.find(tid('tokens-copy-status')).text()).toMatch(/^Press (Ctrl\+C|⌘C) to copy$/)
      } finally {
        vi.useRealTimers()
      }
    })

    it('asks before closing it: the × and Escape keep it open until the person chooses', async () => {
      const w = await made()
      const unload = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(unload)
      expect(unload.defaultPrevented).toBe(true)
      await w.find('.a-sheet__close').trigger('click')
      await settle()
      expect(w.find(tid('tokens-close-guard')).text()).toContain("Close without saving? The token can't be shown again.")
      expect(w.find(tid('tokens-secret')).exists()).toBe(true)
      await w.find(tid('tokens-keep-open')).trigger('click')
      expect(w.find(tid('tokens-close-guard')).exists()).toBe(false)
      await w.find('.a-sheet-scrim').trigger('keydown.esc')
      await settle()
      expect(w.find(tid('tokens-close-guard')).exists()).toBe(true)
      await w.find(tid('tokens-close-anyway')).trigger('click')
      await settle()
      expect(w.find(tid('tokens-secret')).exists()).toBe(false)
      expect(w.html()).not.toContain(SECRET)
      const after = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(after)
      expect(after.defaultPrevented).toBe(false)
    })

    it("I've saved it closes at once with no guard, and the secret never reaches the console, storage or the list", async () => {
      const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(k => vi.spyOn(console, k).mockImplementation(() => {}))
      const w = await made()
      await w.find(tid('tokens-done')).trigger('click')
      await settle()
      expect(w.find(tid('tokens-close-guard')).exists()).toBe(false)
      expect(w.find(tid('tokens-secret')).exists()).toBe(false)
      expect(w.html()).not.toContain(SECRET)
      for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(SECRET)
      expect(JSON.stringify(localStorage)).not.toContain(SECRET)
      expect(JSON.stringify(sessionStorage)).not.toContain(SECRET)
      expect(JSON.stringify(api.tokens.mock.results)).not.toContain(SECRET)
      spies.forEach(spy => spy.mockRestore())
    })

    it('forgets the secret when the page goes away', async () => {
      const w = await made()
      expect(w.html()).toContain(SECRET)
      w.destroy()
      expect(document.body.innerHTML).not.toContain(SECRET)
    })
  })

  it('keeps the sheet open while waiting to show the one-time result', async () => {
    let finish!: (made: CreatedAccountToken) => void
    api.createToken.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const w = await mountPage()
    await startMaking(w)
    await w.get('form').trigger('submit')
    const cancel = w.findAll('button').wrappers.find(b => b.text().trim() === 'Cancel')!
    expect(cancel.attributes('aria-disabled')).toBe('true')
    await w.get('[aria-label="Close"]').trigger('click')
    await settle()
    expect(w.get('form').exists()).toBe(true)
    finish({ ...token(), token: SECRET })
    await settle()
    expect(w.get(tid('tokens-secret')).text()).toBe(SECRET)
    await w.get('[aria-label="Close"]').trigger('click')
    await settle()
    expect(w.get(tid('tokens-close-guard')).exists()).toBe(true)
  })

  it('revokes after a confirm, and says so', async () => {
    const w = await mountPage()
    await w.find(tid('token-revoke-t1')).trigger('click')
    await settle()
    expect(document.body.textContent).toContain('Revoke “ci-laptop”?')
    await w.find(tid('tokens-revoke-confirm')).trigger('click')
    await settle()
    expect(api.revokeToken).toHaveBeenCalledWith('t1')
  })

  it('rotates: asks how long the old secret keeps working, then shows the new one once', async () => {
    const w = await mountPage()
    await w.find(tid('token-rotate-t1')).trigger('click')
    await settle()
    expect(document.body.textContent).toContain('Rotate “ci-laptop”?')
    await w.find(tid('tokens-rotate-confirm')).trigger('click')
    await settle()
    expect(api.rotateToken).toHaveBeenCalledTimes(1)
    expect(api.rotateToken.mock.calls[0][0]).toBe('t1')
    expect(api.rotateToken.mock.calls[0][1]).toBe(24)
    expect(w.find(tid('tokens-secret')).text()).toBe(SECRET)
    expect(w.find(tid('tokens-old-secret')).text()).toContain('Works until')
    w.destroy()
    expect(document.body.innerHTML).not.toContain(SECRET)
  })

  it('refuses a grace period the console would refuse', async () => {
    const w = await mountPage()
    await w.find(tid('token-rotate-t1')).trigger('click')
    await settle()
    await w.find(tid('tokens-grace')).setValue('200')
    expect(w.find(tid('tokens-rotate-confirm')).attributes('aria-disabled')).toBe('true')
    expect(document.body.textContent).toContain('from 0 to 168')
    await w.find(tid('tokens-grace')).setValue('0')
    expect(w.find(tid('tokens-rotate-confirm')).attributes('aria-disabled')).toBeUndefined()
  })

  it('takes custom days from 1 to 365 and sends them', async () => {
    const w = await mountPage()
    await startMaking(w)
    const custom = w.findAll('button').wrappers.find(b => b.text().trim() === 'Custom')!
    await custom.trigger('click')
    await w.find(tid('tokens-days')).setValue('400')
    expect(w.find(tid('tokens-days-error')).text()).toContain('from 1 to 365')
    expect(w.find(tid('tokens-create')).attributes('aria-disabled')).toBe('true')
    await w.find(tid('tokens-days')).setValue('45')
    expect(w.find(tid('tokens-days-error')).exists()).toBe(false)
    await w.find('form').trigger('submit')
    await settle()
    expect(api.createToken.mock.calls[0][0].expires_in_days).toBe(45)
  })

  it('lights the new row after the sheet closes, then lets it go', async () => {
    const w = await mountPage()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await w.find(tid('token-rotate-t1')).trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    await w.find(tid('tokens-rotate-confirm')).trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    await w.find(tid('tokens-done')).trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(w.find(tid('token-row')).classes()).toContain('tok-row--new')
    await vi.advanceTimersByTimeAsync(6100)
    expect(w.find(tid('token-row')).classes()).not.toContain('tok-row--new')
  })

  describe('which printers', () => {
    const owned = [{ id: 'p1', name: 'Studio M1' }, { id: 'p2', name: 'Garage M1' }]

    it('offers nothing when there are no printers, or when the token has no printer permissions', async () => {
      const none = await mountPage(ctx(undefined, []))
      await startMaking(none)
      expect(none.find(tid('tokens-printers')).exists()).toBe(false)

      const w = await mountPage(ctx(undefined, owned))
      await startMaking(w)
      expect(w.find(tid('tokens-printers')).text()).toContain('All my printers (2)')
      expect(w.find(tid('tokens-perm-printers:control')).exists()).toBe(false)
      await w.find(tid('tokens-perm-files:read')).setChecked(false)
      expect(w.find(tid('tokens-printers')).exists()).toBe(false)
    })

    it('sends no list for "all", and only the chosen ones for "only some"', async () => {
      const w = await mountPage(ctx(undefined, owned))
      await startMaking(w)
      await w.find('form').trigger('submit')
      await settle()
      expect(api.createToken.mock.calls[0][0]).not.toHaveProperty('printer_ids')

      await w.find(tid('tokens-done')).trigger('click')
      await startMaking(w)
      await w.find(tid('tokens-printers-some')).setChecked(true)
      expect(w.find(tid('tokens-printers-error')).text()).toBe('Pick at least one printer.')
      expect(w.find(tid('tokens-create')).attributes('aria-disabled')).toBe('true')
      await w.find(tid('tokens-printer-p2')).setChecked(true)
      await w.find('form').trigger('submit')
      await settle()
      expect(api.createToken.mock.calls[1][0].printer_ids).toEqual(['p2'])
    })

    it('says so when a writing token would name more printers than the console takes', async () => {
      const many = Array.from({ length: 101 }, (_, i) => ({ id: `p${i}`, name: `M1 ${i}` }))
      const w = await mountPage(ctx(undefined, many))
      await startMaking(w)
      expect(w.find(tid('tokens-printers-error')).exists()).toBe(false)
      await w.find(tid('tokens-perm-files:write')).setChecked(true)
      expect(w.find(tid('tokens-printers-error')).text()).toContain('more than 100')
      expect(w.find(tid('tokens-create')).attributes('aria-disabled')).toBe('true')
    })
  })
})
