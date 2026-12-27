/// <reference types="vitest/jsdom" />
import { beforeEach, vi } from 'vitest'
import { resetNmcliQueue } from '@/services/wifi/nmcli-queue'
// KAN-13965: no unit test reaches the network.
import './no-network'

// Vitest 1 keeps Node's Web Storage globals when present. Use the same
// window as Storage.prototype, including when tests spy on the getters.
if (typeof jsdom !== 'undefined') {
  for (const key of ['localStorage', 'sessionStorage'] as const) {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      enumerable: true,
      get: () => jsdom.window[key]
    })
  }
}

// Vitest 1 keeps Node's Web Storage globals when present. Use the same
// window as Storage.prototype, including when tests spy on the getters.
if (typeof jsdom !== 'undefined') {
  for (const key of ['localStorage', 'sessionStorage'] as const) {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      enumerable: true,
      get: () => jsdom.window[key]
    })
  }
}

vi.mock('vue', async () => {
  const Vue = await vi.importActual('vue') as any

  Vue.default.config.productionTip = false
  Vue.default.config.devtools = false

  return Vue
})

// The Wi-Fi call queue is module state: a test that leaves a call hanging must not hold the next test's.
beforeEach(() => resetNmcliQueue())
