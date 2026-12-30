import Vue from 'vue'
import Vuex from 'vuex'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { actions } from '../actions'
import { mutations } from '../mutations'
import { defaultState } from '../state'
import type { RootState } from '@/store/types'
import { EventBus } from '@/eventBus'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'

Vue.use(Vuex)

const RAW = 'muon-link policy refused this request: not on the remote allowlist; unlisted endpoints are Owner-only by default'

function fixture (apiUrl: string) {
  return new Vuex.Store<RootState>({
    modules: {
      socket: { namespaced: true, state: defaultState(), actions, mutations },
      config: { namespaced: true, state: { apiUrl } as unknown as RootState['config'] }
    },
    actions: { reset: vi.fn() }
  })
}

const refusal = (method: string, message = RAW) => ({ code: 403, message, __request__: { method } })

afterEach(() => { vi.restoreAllMocks() })

describe('a restart or shut down the printer refuses (KAN-13070)', () => {
  it.each(['machine.reboot', 'machine.shutdown'])('explains a setup refusal for %s', async method => {
    const emit = vi.spyOn(EventBus, '$emit')
    await fixture(MANAGED_API_URL).dispatch('socket/onSocketError', { ...refusal(method), data: { reason: 'setup_not_finished' } })
    expect(emit).toHaveBeenCalledWith(expect.any(String), { type: 'error' })
  })

  it.each(['machine.reboot', 'machine.shutdown'])('%s over Bluetooth or Muon3D is not toasted: the page says it in place', async method => {
    const emit = vi.spyOn(EventBus, '$emit')
    await fixture(MANAGED_API_URL).dispatch('socket/onSocketError', refusal(method))
    expect(emit).not.toHaveBeenCalled()
  })
  it('on the printer\'s own address, and for any other method, the message still shows', async () => {
    const emit = vi.spyOn(EventBus, '$emit')
    await fixture('http://hazel.local').dispatch('socket/onSocketError', refusal('machine.reboot'))
    await fixture(MANAGED_API_URL).dispatch('socket/onSocketError', refusal('printer.restart'))
    expect(emit).toHaveBeenCalledTimes(2)
  })
})
