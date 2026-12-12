import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

const socket = vi.hoisted(() => ({
  machineReboot: vi.fn(),
  machineShutdown: vi.fn(),
  serverRestart: vi.fn(),
  machineServicesRestart: vi.fn(),
  machineServicesStart: vi.fn(),
  machineServicesStop: vi.fn(),
  printerRestart: vi.fn(),
  printerFirmwareRestart: vi.fn()
}))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))

// eslint-disable-next-line import/first
import ServicesMixin from '../services'

function host (moonraker?: string) {
  const Probe = Vue.extend({ mixins: [ServicesMixin as never], render: h => h('i') })
  const store = {
    state: { server: { system_info: moonraker === undefined ? {} : { instance_ids: { moonraker } } } },
    commit: vi.fn(),
    dispatch: vi.fn().mockResolvedValue(undefined)
  }
  const w = shallowMount(Probe, { mocks: { $store: store } })
  return { w, vm: w.vm as never as Record<string, any>, store }
}

afterEach(() => { vi.clearAllMocks() })

describe('ServicesMixin.moonrakerServiceName', () => {
  it('uses the reported instance name, else moonraker', () => {
    expect(host('moonraker2').vm.moonrakerServiceName).toBe('moonraker2')
    expect(host().vm.moonrakerServiceName).toBe('moonraker')
  })
})

describe('ServicesMixin service commands', () => {
  it('reboots and shuts the host down through the socket', () => {
    const { vm } = host()
    vm.hostReboot(); vm.hostShutdown()
    expect(socket.machineReboot).toHaveBeenCalledTimes(1)
    expect(socket.machineShutdown).toHaveBeenCalledTimes(1)
  })

  it('restarts moonraker itself through the server, and marks the socket disconnecting', () => {
    const { vm, store } = host('moonraker2')
    vm.serviceRestartMoonraker()
    expect(socket.serverRestart).toHaveBeenCalledTimes(1)
    expect(store.commit).toHaveBeenCalledWith('socket/setSocketDisconnecting', true)
    expect(socket.machineServicesRestart).not.toHaveBeenCalled()
  })

  it('restarts another service by name without the server restart', async () => {
    const { vm } = host()
    await vm.serviceRestartByName('crowsnest')
    expect(socket.machineServicesRestart).toHaveBeenCalledWith('crowsnest')
    expect(socket.serverRestart).not.toHaveBeenCalled()
  })

  it('resets Klipper first when restarting the klipper service', async () => {
    const { vm, store } = host()
    await vm.serviceRestartByName('klipper')
    expect(socket.machineServicesRestart).toHaveBeenCalledWith('klipper')
    expect(store.commit).toHaveBeenCalledWith('socket/setAcceptNotifications', false)
    expect(store.dispatch).toHaveBeenCalledWith('server/resetKlippy', undefined, { root: true })
    expect(store.dispatch).toHaveBeenCalledWith('reset', ['printer', 'charts', 'wait'], { root: true })
  })

  it('starts and stops a service by name', async () => {
    const { vm } = host()
    await vm.serviceStartByName('klipperscreen')
    await vm.serviceStopByName('klipperscreen')
    expect(socket.machineServicesStart).toHaveBeenCalledWith('klipperscreen')
    expect(socket.machineServicesStop).toHaveBeenCalledWith('klipperscreen')
  })

  it('refuses to stop moonraker itself, and sends nothing', async () => {
    const { vm } = host()
    await expect(vm.serviceStopByName('moonraker')).rejects.toThrow('Stopping the moonraker service is not supported')
    expect(socket.machineServicesStop).not.toHaveBeenCalled()
  })

  it('restartKlippy and firmwareRestartKlippy reset, then send their restart', async () => {
    const { vm } = host()
    await vm.restartKlippy()
    expect(socket.printerRestart).toHaveBeenCalledTimes(1)
    await vm.firmwareRestartKlippy()
    expect(socket.printerFirmwareRestart).toHaveBeenCalledTimes(1)
  })
})
