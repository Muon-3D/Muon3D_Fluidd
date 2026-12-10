import { describe, expect, it, vi } from 'vitest'
import { isPrinterPagePath, scopedPath } from '../printerPagePaths'
import { sectionOf, visiblePages } from '../printerSections'

vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'local', isForeignSlug: () => false }))
vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))

describe('the per-printer Connection page route (KAN-9362)', () => {
  it('is a flat printer page, like Wi-Fi and System', () => {
    expect(isPrinterPagePath('/connection')).toBe(true)
    expect(scopedPath('/connection', 'workshop-m1')).toBe('/workshop-m1/connection')
  })

  it('belongs to Settings and adds no tab of its own', () => {
    expect(sectionOf('/connection')?.id).toBe('settings')
    const ctx = { slicer: false, camera: null, history: true, timelapse: false, diagnostics: true, foreign: false }
    const settings = sectionOf('/connection')!
    expect(visiblePages(settings, ctx).map(p => p.path)).not.toContain('/connection')
  })
})
