import { expect, it, vi } from 'vitest'
import { accountApi } from '../api'
import { accountRequest } from '../client'
import * as plan from '../plan-export'

vi.mock('../client', () => ({ accountRequest: vi.fn(async () => ({})) }))

it('routes each retained Control operation through the account client', async () => {
  const link = { lifetime: '1h', max_uses: 1, role: 'viewer', approve_each: true } as const
  const operations: Record<keyof typeof accountApi, [() => Promise<unknown>, string, string]> = {
    config: [accountApi.config, 'GET', '/config'],
    me: [accountApi.me, 'GET', '/me'],
    sessions: [accountApi.sessions, 'GET', '/me/sessions'],
    endSession: [() => accountApi.endSession('a/b'), 'DELETE', '/me/sessions/a%2Fb'],
    endSessions: [() => accountApi.endSessions('others'), 'DELETE', '/me/sessions?scope=others'],
    events: [accountApi.events, 'GET', '/me/events'],
    passkeyCreate: [() => accountApi.passkeyCreate('', {}, ''), 'POST', '/me/passkeys'],
    renamePasskey: [() => accountApi.renamePasskey('a/b', ''), 'PATCH', '/me/passkeys/a%2Fb'],
    removePasskey: [() => accountApi.removePasskey('a/b'), 'DELETE', '/me/passkeys/a%2Fb'],
    unlinkIdentity: [() => accountApi.unlinkIdentity('a/b'), 'DELETE', '/me/identities/a%2Fb'],
    totpBegin: [accountApi.totpBegin, 'POST', '/me/totp'],
    totpConfirm: [() => accountApi.totpConfirm(''), 'POST', '/me/totp/confirm'],
    totpOff: [() => accountApi.totpOff(''), 'DELETE', '/me/totp'],
    newRecoveryCodes: [accountApi.newRecoveryCodes, 'POST', '/me/totp/recovery-codes'],
    changePassword: [() => accountApi.changePassword(''), 'PUT', '/me/password'],
    preferences: [accountApi.preferences, 'GET', '/me/preferences'],
    setPreferences: [() => accountApi.setPreferences({}), 'PUT', '/me/preferences'],
    plan: [accountApi.plan, 'GET', '/me/plan'],
    deleteAccount: [() => accountApi.deleteAccount({}), 'DELETE', '/me'],
    cancelDeletion: [accountApi.cancelDeletion, 'POST', '/me/deletion/cancel'],
    connectedApps: [accountApi.connectedApps, 'GET', '/me/connected-apps'],
    disconnectApp: [() => accountApi.disconnectApp('a/b'), 'DELETE', '/me/connected-apps/a%2Fb'],
    shares: [() => accountApi.shares('a/b'), 'GET', '/printers/a%2Fb/shares'],
    share: [() => accountApi.share('p', '', 'viewer', null), 'POST', '/printers/p/shares'],
    removeShare: [() => accountApi.removeShare('p', 'a/b'), 'DELETE', '/printers/p/shares/a%2Fb'],
    invites: [() => accountApi.invites('p'), 'GET', '/printers/p/invites'],
    sendInvite: [() => accountApi.sendInvite('p', '', 'viewer', null), 'POST', '/printers/p/invites'],
    withdrawInvite: [() => accountApi.withdrawInvite('p', 'a/b'), 'DELETE', '/printers/p/invites/a%2Fb'],
    links: [() => accountApi.links('p'), 'GET', '/printers/p/links'],
    createLink: [() => accountApi.createLink('p', link), 'POST', '/printers/p/links'],
    revokeLink: [() => accountApi.revokeLink('p', 'a/b'), 'DELETE', '/printers/p/links/a%2Fb'],
    approvals: [accountApi.approvals, 'GET', '/approvals'],
    requestAccess: [() => accountApi.requestAccess('p'), 'POST', '/printers/p/access-requests'],
    approval: [() => accountApi.approval('a/b'), 'GET', '/approvals/a%2Fb'],
    answerApproval: [() => accountApi.answerApproval('a/b', false), 'POST', '/approvals/a%2Fb']
  }
  expect(Object.keys(accountApi).sort()).toEqual(Object.keys(operations).sort())
  for (const [run, method, path] of Object.values(operations)) {
    vi.mocked(accountRequest).mockClear()
    await run()
    expect(accountRequest).toHaveBeenCalledOnce()
    expect(vi.mocked(accountRequest).mock.calls[0].slice(0, 2)).toEqual([method, '/v1' + path])
  }
})

it('keeps the plan summary and export status without the retired request form', () => {
  expect(plan.planView({ plan: { name: '' } }).credits).toBeNull()
  expect(plan.exportStatusText({ status: 'ready' })).toBe('Ready')
  for (const key of ['EXPORT_PARTS', 'exportIsOpen', 'exportsFrom']) expect(plan).not.toHaveProperty(key)
})
