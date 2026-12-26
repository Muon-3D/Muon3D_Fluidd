import { beforeEach, vi } from 'vitest'
import { resetNmcliQueue } from '@/services/wifi/nmcli-queue'
// KAN-13965: no unit test reaches the network.
import './no-network'

vi.mock('vue', async () => {
  const Vue = await vi.importActual('vue') as any

  Vue.default.config.productionTip = false
  Vue.default.config.devtools = false

  return Vue
})

// The Wi-Fi call queue is module state: a test that leaves a call hanging must not hold the next test's.
beforeEach(() => resetNmcliQueue())
