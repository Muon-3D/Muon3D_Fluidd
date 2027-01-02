import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import newState from '@/services/muon-setup/__tests__/fixtures/state.01-new.json'
import networkPhone from '@/services/muon-setup/__tests__/fixtures/state.02-network-phone-driver.json'

// Each page has one attempt, just like a fresh document after Try again.
async function openPage (held = false) {
  const { setupState } = await import('@/services/muon-setup/state')
  const { default: SetupWifiSteps } = await import('../SetupWifiSteps.vue')
  const { loadWalk } = await import('../load-walk')
  const decoration = await import('@/util/decoration')
  const load = decoration.loadDecoration
  let resume!: (ok: boolean) => void
  const slow = new Promise<boolean>(resolve => { resume = resolve })
  const loading = vi.spyOn(decoration, 'loadDecoration').mockImplementation(async (names, fetch) => {
    if (names.includes('walk') && !await slow) throw new Error('offline')
    return load(names, fetch)
  })
  setupState.local.clientId = networkPhone.driver.client_id
  setupState.state = JSON.parse(JSON.stringify(held ? networkPhone : newState))
  const client = {
    options: vi.fn(),
    networks: vi.fn(async () => null),
    post: vi.fn(),
    postClock: vi.fn(),
    claimDriver: vi.fn(async () => ({ ok: true }))
  }
  const page = mount(SetupWifiSteps, {
    propsData: { client },
    stubs: { SetupStage: true, VIcon: true, VProgressCircular: true },
    mocks: { $t: String }
  })
  const start = () => page.get('[data-tid=setup-start]').trigger('click')
  const finish = async (ok = true) => {
    resume(ok)
    await loadWalk()
    await page.vm.$nextTick()
  }
  return { page, client, start, finish, loading }
}

afterEach(() => {
  for (const name of ['walk', 'stage', 'characters']) document.documentElement.style.removeProperty('--setup-' + name)
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.resetModules()
})

it('one press waits for the slow steps before claiming and sending the clock', async () => {
  vi.stubEnv('PROD', true)
  for (const name of ['walk', 'stage', 'characters']) document.documentElement.style.setProperty('--setup-' + name, '1')
  const { page, client, start, finish } = await openPage()
  try {
    await start()
    expect(client.claimDriver).not.toHaveBeenCalled()
    expect(page.get('[data-tid=setup-start]').text()).toMatch(/loading/i)
    await finish()
    expect(client.claimDriver).toHaveBeenCalledOnce()
    expect(client.postClock).toHaveBeenCalledOnce()
  } finally { page.destroy() }
})

it.each(['module', 'walk', 'stage', 'characters'])('a missing module or stylesheet (%s) claims nothing and only offers a fresh page', async missing => {
  vi.stubEnv('PROD', true)
  for (const name of ['walk', 'stage', 'characters']) {
    if (name !== missing) document.documentElement.style.setProperty('--setup-' + name, '1')
  }
  const { page, client, start, finish, loading } = await openPage()
  const reload = vi.fn()
  vi.stubGlobal('location', { ...window.location, reload })
  try {
    await start()
    await finish(missing !== 'module')
    expect(client.claimDriver).not.toHaveBeenCalled()
    expect(client.postClock).not.toHaveBeenCalled()
    expect(client.post).not.toHaveBeenCalled()
    expect(page.get('[role=alert]').text()).toContain("Couldn't load")
    expect(reload).not.toHaveBeenCalled()
    await page.get('.setup-primary button').trigger('click')
    expect(reload).toHaveBeenCalledOnce()
    expect(loading.mock.calls.filter(([names]) => names.includes('walk'))).toHaveLength(1)
  } finally { page.destroy() }
})

it('leaving during the wait cancels the press', async () => {
  const { page, client, start, finish } = await openPage()
  await start()
  page.destroy()
  await finish()
  expect(client.claimDriver).not.toHaveBeenCalled()
})

it('a returning page waits even to scan and never scans after failure', async () => {
  const { page, client, finish } = await openPage(true)
  try {
    await finish(false)
    expect(client.networks).not.toHaveBeenCalled()
    expect(page.get('[role=alert]').text()).toContain("Couldn't load")
  } finally { page.destroy() }
})

it('a printer mismatch during automatic Start cancels the claim', async () => {
  const { page, client, finish } = await openPage()
  try {
    await page.setProps({ autoStart: true })
    await page.vm.$nextTick()
    await page.setProps({ autoStart: false })
    await finish()
    expect(client.claimDriver).not.toHaveBeenCalled()
  } finally { page.destroy() }
})
