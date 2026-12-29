import { expect, it, vi } from 'vitest'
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
