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
