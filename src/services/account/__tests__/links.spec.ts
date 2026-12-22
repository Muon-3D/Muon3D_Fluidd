import { afterEach, describe, expect, it, vi } from 'vitest'
import { ACCOUNTS_ACCOUNT_URL, accountPageUrl, accountsHostAccountUrl, accountsSignUpUrl } from '../links'
import * as accountsMod from '@/services/muon-cloud/accounts'

describe('account links helper', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('builds accounts.muon3d.com URLs for each section', () => {
    expect(accountsHostAccountUrl()).toBe(ACCOUNTS_ACCOUNT_URL)
    expect(accountsHostAccountUrl('overview')).toBe(ACCOUNTS_ACCOUNT_URL)
    expect(accountsHostAccountUrl('security')).toBe(`${ACCOUNTS_ACCOUNT_URL}/security`)
    expect(accountsHostAccountUrl('devices')).toBe(`${ACCOUNTS_ACCOUNT_URL}/sessions`)
    expect(accountsHostAccountUrl('data')).toBe(`${ACCOUNTS_ACCOUNT_URL}/privacy`)
    expect(accountsHostAccountUrl('printers')).toBe(`${ACCOUNTS_ACCOUNT_URL}/printers`)
    expect(accountsHostAccountUrl('tokens')).toBe(`${ACCOUNTS_ACCOUNT_URL}/tokens`)
  })

  it.each([true, false])('uses the accounts host independently of the sign-in flag (%s)', enabled => {
    vi.spyOn(accountsMod, 'accountsSignInEnabled').mockReturnValue(enabled)
    expect(accountPageUrl()).toBe(ACCOUNTS_ACCOUNT_URL)
    expect(accountPageUrl('tokens')).toBe(`${ACCOUNTS_ACCOUNT_URL}/tokens`)
    expect(accountPageUrl('constructor')).toBe(ACCOUNTS_ACCOUNT_URL)
    expect(accountPageUrl('toString')).toBe(ACCOUNTS_ACCOUNT_URL)
    for (const section of ['library', 'plan', 'appearance']) expect(accountPageUrl(section)).toBe(`/settings/${section}`)
  })

  it('builds the sign-up URL in Control, not on the accounts host', () => {
    expect(accountsSignUpUrl()).toBe('/sign-in')
    expect(accountsSignUpUrl()).not.toContain(ACCOUNTS_ACCOUNT_URL)
  })
})
