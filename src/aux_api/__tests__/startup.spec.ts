import axios, { type AxiosAdapter } from 'axios'
import Vue from 'vue'
import { expect, it, vi } from 'vitest'
import { setAuxApiBasePath, useAuxApi } from '../useAuxApi'

vi.mock('@/store', () => ({ default: { dispatch: vi.fn(async () => false) } }))

it('does not probe the Aux schema when opening a printer, but still reads it for Wi-Fi', async () => {
  const calls: string[] = []
  const adapter: AxiosAdapter = async config => {
    calls.push(config.url!)
    return { data: { paths: {} }, status: 200, statusText: 'OK', headers: {}, config }
  }
  const previous = Vue.$httpClient
  Vue.$httpClient = axios.create({ adapter }) as typeof Vue.$httpClient
  try {
    const aux = useAuxApi()
    setAuxApiBasePath(window.location.origin)
    await Vue.nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(calls).toEqual([])
    expect((await aux.openapi()).data).toEqual({ paths: {} })
    expect(calls).toEqual([window.location.origin + '/server/aux/openapi.json'])
  } finally {
    Vue.$httpClient = previous
  }
})

it('builds only the live device clients, leaving software updates to the routed update service', () => {
  const api = useAuxApi()
  expect(api).not.toHaveProperty('update')
  expect(api).not.toHaveProperty('isReachable')
  expect(api.ap).toBeDefined()
  expect(api.wifi).toBeDefined()
  expect(api.devMode).toBeDefined()
})
