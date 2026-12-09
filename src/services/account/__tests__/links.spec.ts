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

  it('never treats inherited object keys as account sections', () => {
    vi.spyOn(accountsMod, 'accountsSignInEnabled').mockReturnValue(true)
    expect(accountPageUrl('constructor')).toBe('/account/constructor')
    expect(accountPageUrl('toString')).toBe('/account/toString')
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

  it('keeps tokens, library, plan and sign-up in Control when the flag is on', () => {
    vi.spyOn(accountsMod, 'accountsSignInEnabled').mockReturnValue(true)
    expect(accountPageUrl('tokens')).toBe('/account/tokens')
    expect(accountPageUrl('library')).toBe('/account/library')
    expect(accountPageUrl('plan')).toBe('/account/plan')
    expect(accountsSignUpUrl()).toBe('/sign-in')
  })

  it('builds the sign-up URL in Control, not on the accounts host', () => {
    expect(accountsSignUpUrl()).toBe('/sign-in')
    expect(accountsSignUpUrl()).not.toContain(ACCOUNTS_ACCOUNT_URL)
  })
})
