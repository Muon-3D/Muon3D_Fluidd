import { afterEach, describe, expect, it, vi } from 'vitest'
import { ACCOUNTS_ACCOUNT_URL, accountLinksExternal, accountPageUrl, accountsHostAccountUrl, accountsSignUpUrl } from '../links'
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

  it('points to local /account when accounts sign-in cutover flag is off', () => {
    vi.spyOn(accountsMod, 'accountsSignInEnabled').mockReturnValue(false)
    expect(accountLinksExternal()).toBe(false)
    expect(accountPageUrl()).toBe('/account')
    expect(accountPageUrl('printers')).toBe('/account/printers')
    expect(accountPageUrl('appearance')).toBe('/account/appearance')
  })

  it('points to accounts.muon3d.com/account when accounts sign-in cutover flag is on', () => {
    vi.spyOn(accountsMod, 'accountsSignInEnabled').mockReturnValue(true)
    expect(accountLinksExternal()).toBe(true)
    expect(accountPageUrl()).toBe(ACCOUNTS_ACCOUNT_URL)
    expect(accountPageUrl('security')).toBe(`${ACCOUNTS_ACCOUNT_URL}/security`)
    expect(accountPageUrl('devices')).toBe(`${ACCOUNTS_ACCOUNT_URL}/sessions`)
  })

  it('builds the sign-up URL on accounts host', () => {
    expect(accountsSignUpUrl()).toContain('/signup?client=fluidd')
  })
})
