import { expect, it, vi } from 'vitest'
import store from '@/store'
import { shallowMount } from '@vue/test-utils'
import FileSystemFilterMenu from '@/components/widgets/filesystem/FileSystemFilterMenu.vue'

// Settings stored before a part was removed still name it; they load, and the name is passed over (KAN-13770).
it('passes over a stored file filter that is no longer offered', () => {
  const errors = vi.spyOn(console, 'error')
  const wrapper = shallowMount(FileSystemFilterMenu, {
    propsData: { root: 'config' },
    mocks: {
      $tc: (key: string) => key,
      $store: {
        state: { config: { uiSettings: { fileSystem: { activeFilters: { config: ['crowsnest_backup_files', 'hidden_files'] } } } } },
        getters: {
          'files/getRootProperties': () => ({ filterTypes: ['hidden_files'] }),
          'server/componentSupport': () => true
        }
      }
    }
  })
  expect((wrapper.vm as unknown as { selectedFilterTypes: string[] }).selectedFilterTypes).toEqual(['hidden_files'])
  expect(errors).not.toHaveBeenCalled()
  errors.mockRestore()
  wrapper.destroy()
})

it('loads stored settings and printer status that name removed parts', async () => {
  const errors = vi.spyOn(console, 'error')
  const general = { showRelativeHumidity: false, toolheadControlStyle: 'circle', showBedScrewsAdjustDialogAutomatically: false, defaultToolheadZSpeed: 7 }
  await store.dispatch('config/initUiSettings', { general })
  expect(store.state.config.uiSettings.general.defaultToolheadZSpeed).toBe(7)
  store.commit('printer/setSocketNotify', { key: 'screws_tilt_adjust', payload: { error: false } })
  store.commit('printer/setSocketNotify', { key: 'bed_screws', payload: { is_active: false } })
  expect(errors).not.toHaveBeenCalled()
  errors.mockRestore()
  store.commit('printer/setReset')
})
