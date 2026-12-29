import { expect, it, vi } from 'vitest'

it('can ask for a session without loading the view runtime', async () => {
  const loaded = vi.fn()
  vi.resetModules()
  vi.doMock('vue', async () => {
    loaded()
    return vi.importActual('vue')
  })
  try {
    await import('../session-start')
    expect(loaded).not.toHaveBeenCalled()
  } finally {
    vi.doUnmock('vue')
    vi.resetModules()
  }
})

it('keeps early refusals and observes later changes on the same object', async () => {
  const { deletionState, observeDeletion, deletionRevision, clearDeletion, observeDeletionState } = await import('@/services/muon-cloud/deletion')
  const refusal = { deletion_pending: true, delete_after: 100 }
  observeDeletion('GET', '/v1/me', 403, refusal)
  const { default: Vue } = await import('vue')
  Vue.use(observeDeletionState)
  const vm = new Vue()
  const dates: (number | null)[] = []
  vm.$watch(() => deletionState.deleteAfter, date => dates.push(date), { immediate: true })
  const before = deletionRevision()
  clearDeletion()
  await Vue.nextTick()
  observeDeletion('GET', '/v1/me', 403, refusal, before)
  await Vue.nextTick()
  expect(dates).toEqual([100, null])
  observeDeletion('GET', '/v1/me', 403, refusal)
  await Vue.nextTick()
  expect(dates).toEqual([100, null, 100])
  vm.$destroy()
})

it('evaluates the whole first script without Vue while main is held back', async () => {
  const loaded = vi.fn()
  const previous = location.href
  vi.resetModules()
  vi.doMock('vue', async () => {
    loaded()
    return vi.importActual('vue')
  })
  try {
    history.replaceState(null, '', '/setup')
    vi.stubGlobal('muonAppMayStart', new Promise(() => {}))
    await import('@/start')
    expect(loaded).not.toHaveBeenCalled()
  } finally {
    history.replaceState(null, '', previous)
    vi.unstubAllGlobals()
    vi.doUnmock('vue')
    vi.resetModules()
  }
})

it.each(['before', 'after'])('updates product readers when membership arrives %s the app', async order => {
  vi.resetModules()
  const { observeDeletion } = await import('@/services/muon-cloud/deletion')
  const { announceAccount, SIGNED_OUT } = await import('@/services/muon-cloud/account-events')
  const account = { id: 'test', name: '', email: '', created_at: 1 }
  const answer = (roles: string[]) => observeDeletion('GET', '/v1/me', 200, { account, staff_roles: roles })
  if (order === 'before') answer(['observer'])
  const { default: Vue } = await import('vue')
  const { accountProducts } = await import('@/services/admin/membership')
  const vm = new Vue()
  const seen: string[][] = []
  try {
    vm.$watch(() => accountProducts(account), products => seen.push(products), { immediate: true })
    if (order === 'after') {
      expect(seen).toEqual([[]])
      answer(['observer'])
      await Vue.nextTick()
    }
    expect(seen.at(-1)).toEqual(['admin', 'observability'])
    answer(['staff'])
    await Vue.nextTick()
    expect(seen.at(-1)).toEqual(['fleet', 'admin', 'observability'])
    announceAccount(SIGNED_OUT)
    await Vue.nextTick()
    expect(seen.at(-1)).toEqual([])
  } finally {
    vm.$destroy()
  }
})
