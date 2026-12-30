import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import JobTile from '../tiles/JobTile.vue'
import { tileMount, tileStore } from './fixture'

vi.mock('@/components/ui/M3Dialog.vue', async () => (await import('./fixture')).m3DialogModule)
vi.mock('@/api/socketActions', async () => ({ SocketActions: (await import('./fixture')).socket }))

// Vue 2 creates a watcher for each inherited computed value, even if it is never read.
it('keeps the live tool and job values without installing legacy watchers on every tile', () => {
  const store = tileStore({ printing: true })
  const tile = mount(JobTile, tileMount(store, { stubs: { ...tileMount(store).stubs, 'first-layer-nudges': true } }))
  try {
    expect(tile.text()).toContain('Layer 27 of 63')
    const keys = Object.keys(tile.vm.$options.computed ?? {})
    expect(keys).toEqual(expect.arrayContaining(['activeExtruder', 'allHomed', 'isManualProbeActive', 'controlReady', 'layer', 'layers']))
    const retired = [
      'hasMultipleExtruders', 'extruderReady', 'nozzleDiameter', 'xyHomed', 'xHomed', 'yHomed', 'zHomed',
      'xHasMultipleSteppers', 'yHasMultipleSteppers', 'zHasMultipleSteppers', 'hasHomingOverride',
      'layerFact', 'filamentFact', 'spoolFact', 'runningFor', 'slicerSaid', 'nozzleTile', 'bedTile'
    ]
    expect(keys.filter(key => retired.includes(key))).toEqual([])
  } finally {
    tile.destroy()
  }
})
