/**
 * A printer may report a component Control has no screen for, send its notifications, and have settings stored for it
 * from before. None of that may raise an error. Spoolman is the case held here.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SocketActions } from '@/api/socketActions'
import { EventBus } from '@/eventBus'
import store from '@/store'

afterEach(() => { vi.restoreAllMocks() })

const quiet = () => {
  for (const name of Object.keys(SocketActions)) {
    if (typeof (SocketActions as any)[name] === 'function') vi.spyOn(SocketActions as any, name).mockResolvedValue(undefined)
  }
  return vi.spyOn(EventBus, '$emit')
}

describe('a printer that reports spoolman', () => {
  it('its component list and notifications cause no error', async () => {
    const said = quiet()
    await store.dispatch('server/onServerInfo', { components: ['spoolman'], failed_components: [], registered_directories: [], warnings: [], klippy_state: 'ready', moonraker_version: 'v0.9.3', api_version_string: '1.5.0' })
    // The names the socket makes of notify_active_spool_set and notify_spoolman_status_changed.
    await store.dispatch('socket/notifyActiveSpoolSet', { spool_id: 3 })
    await store.dispatch('socket/notifySpoolmanStatusChanged', { spoolman_connected: true })
    await store.dispatch('socket/notifySpoolmanStatusChanged', { spoolman_connected: false })
    expect(store.getters['server/componentSupport']('spoolman')).toBe(true)
    expect(said).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ type: 'error' }))
  })

  it('settings stored for it load beside the others without error', async () => {
    quiet()
    await store.dispatch('config/initUiSettings', {
      general: { instanceName: 'Hazel' },
      spoolman: { autoSpoolSelectionDialog: true, warnOnNotEnoughFilament: false, preferDeviceCamera: true },
      tableHeaders: { spoolman: [{ value: 'id', visible: false }] }
    })
    expect((store.state as any).config.uiSettings.general.instanceName).toBe('Hazel')
  })
})
