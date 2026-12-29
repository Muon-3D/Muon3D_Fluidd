import type { ComponentOptions } from 'vue'
import type Vue from 'vue'
import { expect, it, vi } from 'vitest'
import { overviewTiles } from '../registry'

vi.mock('@/api/socketActions', async () => ({ SocketActions: (await import('./fixture')).socket }))

const options = (id: string) => (overviewTiles.find(tile => tile.id === id)!.component as unknown as { options: ComponentOptions<Vue> }).options

it.each(['hotend', 'bed', 'filament', 'mode', 'position', 'jog', 'zoffset', 'macros', 'fans', 'lighting', 'care', 'library'])(
  '%s keeps the panel controls and size without binding file transfers or job history',
  id => {
    const tile = options(id)
    expect(tile.props).toHaveProperty('size')
    expect(tile.methods).toHaveProperty('pagePath')
    expect(tile.methods).toHaveProperty('isHomed')
    expect(tile.watch).toHaveProperty('controlReady')
    expect(tile.watch).toHaveProperty('printerState')
    expect(tile.methods).not.toHaveProperty('uploadFiles')
    expect(tile.methods).not.toHaveProperty('printAgain')
    expect(tile.computed).not.toHaveProperty('recentJobs')
  }
)

it('keeps the thumbnail and print helpers on the job tile and the active job on the graph', () => {
  expect(options('job').methods).toHaveProperty('getThumbUrl')
  expect(options('job').methods).toHaveProperty('printAgain')
  expect(options('job').computed).toHaveProperty('recentJobs')
  expect(options('graph').computed).toHaveProperty('jobFile')
})
