import { describe, expect, it, vi } from 'vitest'
import { isDeniedNavigation } from '@/swNavigation'
import { canOpenInDesign, designUrl } from '../designUrl'
import { DESIGN_CAPABILITIES, startDesignHost } from '../host'
import { readDesignOpen } from '../intent'

const item = 'a73911ac-5e89-4e9c-9090-17edb2b8ef1d'
const NONCE = '0123456789abcdef0123456789abcdef'

describe('Open in Design links', () => {
  it('takes only a Library item id and a version number', () => {
    expect(readDesignOpen({ library: item })).toEqual({ item, version: null })
    expect(readDesignOpen({ library: item, version: '3' })).toEqual({ item, version: 3 })
    for (const query of [
      {}, { library: 'x' }, { library: [item, item] }, { library: item, version: '0' },
      { library: item, version: ['1', '2'] }, { library: item, version: '1.5' }, { library: item, publication: 'share' }
    ]) expect(readDesignOpen(query)).toBeNull()
  })

  it('offers Design only for an item with a design or STEP file', () => {
    expect(canOpenInDesign({ format: 'm3dd' })).toBe(true)
    expect(canOpenInDesign({ format: '3mf', project_format: 'step' })).toBe(true)
    expect(canOpenInDesign({ format: '3mf', cad_source_file_id: item })).toBe(true)
    expect(canOpenInDesign({ format: '3mf', project_format: '3mf' })).toBe(false)
    expect(canOpenInDesign({ format: 'stl' })).toBe(false)
  })

  it('looks for Design beside Control unless the build says where it is', () => {
    expect(designUrl('', 'https://control.test/x')?.href).toBe('https://control.test/design/embed.html')
    expect(designUrl('https://design.test/embed.html', 'https://control.test/')?.origin).toBe('https://design.test')
  })
})

describe('the Design frame\'s host', () => {
  function start () {
    const posted: any[] = []
    const frameWindow = { postMessage: vi.fn((message: any, _origin: string, transfer: any[]) => posted.push({ message, port: transfer[0] })) }
    let listener: (event: any) => void = () => {}
    const frame = { contentWindow: frameWindow, src: '' } as unknown as HTMLIFrameElement
    const bridge = startDesignHost({
      frame,
      designUrl: new URL('https://design.test/embed.html'),
      library: { status: vi.fn(), preferences: vi.fn(), save: vi.fn(), get: vi.fn(), source: vi.fn(), browse: vi.fn() } as any,
      theme: 'dark',
      hostVersion: 'test',
      target: { addEventListener: (_: string, l: any) => { listener = l }, removeEventListener: () => {} } as any
    })
    const hello = (origin: string) => listener({
      origin,
      source: frameWindow,
      data: { protocol: 'printer-bridge', type: 'hello', versions: [1], app: 'muon3d-design', appVersion: 't', nonce: NONCE, features: ['library', 'library.source'] }
    })
    return { bridge, frame, posted, hello }
  }

  it('answers only its frame\'s origin, and grants the Library with no printer capability', () => {
    const { bridge, frame, posted, hello } = start()
    expect(frame.src).toBe('https://design.test/embed.html')
    hello('https://elsewhere.test')
    expect(posted).toHaveLength(0)
    hello('https://design.test')
    expect(posted[0].message.capabilities).toEqual(DESIGN_CAPABILITIES)
    expect(DESIGN_CAPABILITIES.filter(name => /print|file|moonraker|gcode|status/.test(name))).toEqual([])
    expect(bridge.clientFeatures).toContain('library.source')
    bridge.close()
  })
})

describe('the service worker', () => {
  it('leaves Design\'s own pages to the server and keeps the /design route', () => {
    expect(isDeniedNavigation('/design/embed.html')).toBe(true)
    expect(isDeniedNavigation('/design?library=x')).toBe(false)
    expect(isDeniedNavigation('/design')).toBe(false)
  })
})
