import { describe, expect, it } from 'vitest'
import { opennessOf } from '../openness'

describe('How open is this printer (KAN-9230)', () => {
  it('says nothing when who can get in is unknown', () => {
    expect(opennessOf(undefined, 'open', 'standard')).toBeNull()
    expect(opennessOf(null, null, null)).toBeNull()
  })

  it('ties entry, preset and levels together', () => {
    const o = opennessOf('protected', 'protected', 'standard')!
    expect(o.headline).toBe('This printer is protected.')
    expect(o.lines.map(l => l.id)).toEqual(['entry', 'preset', 'levels'])
    expect(o.lines[0].text).toBe('Protected: only people you have let in can get in.')
    expect(o.lines[1].text).toMatch(/^Protected\. The owner and the people they share the printer with/)
    expect(o.lines[2].text).toBe('Standard.')
  })

  it('flags a protected door with an open settings preset, and the other way round', () => {
    expect(opennessOf('protected', 'open', 'relaxed')!.headline).toBe('Entry is protected, but its Security settings follow the Open preset.')
    expect(opennessOf('open', 'protected', 'strict')!.headline).toBe('Entry is open, but its Security settings follow the Protected preset.')
  })

  it('shows Locked-down when the printer is in it, without offering to set it', () => {
    const o = opennessOf('protected', 'locked-down', null)!
    expect(o.headline).toBe('Entry is protected, and only the owner may use its Security settings.')
    expect(o.lines[1].text).toBe("Locked-down. Only the owner can use any of the printer's Security settings.")
    expect(o.lines.find(l => l.id === 'levels')).toBeUndefined()
  })

  it('leaves the preset line out when it cannot be read, and says Custom for a mix', () => {
    expect(opennessOf('open', null, 'standard')!.lines.map(l => l.id)).toEqual(['entry', 'levels'])
    expect(opennessOf('open', 'custom', null)!.lines[1].text).toBe('Custom. Its Security settings are not one of the three presets, so some may be more open than others.')
    expect(opennessOf('open', 'custom', null)!.headline).toBe('Entry is open; its Security settings are custom.')
  })

  it('never says protected on entry alone: loading, a failed read and a custom mix say only what is known', () => {
    // Loading, refused or failed: no preset read.
    expect(opennessOf('protected', null, 'standard')!.headline).toBe('Entry is protected.')
    expect(opennessOf('open', null, null)!.headline).toBe('Entry is open.')
    expect(opennessOf('protected', null, 'standard')!.lines.map(l => l.id)).toEqual(['entry', 'levels'])
    // A custom mix can leave Wi-Fi, updates or USB printing open.
    expect(opennessOf('protected', 'custom', 'standard')!.headline).toBe('Entry is protected; some settings are not.')
    expect(opennessOf('open', 'custom', null)!.headline).toBe('Entry is open; its Security settings are custom.')
    // "protected" outright only when both agree.
    expect(opennessOf('protected', 'protected', null)!.headline).toBe('This printer is protected.')
    expect(opennessOf('open', 'open', null)!.headline).toBe('This printer is open.')
  })

  it("says the Security section's own words, and keeps the hotspot name and developer mode with the owner", () => {
    const o = opennessOf('protected', 'protected', null)!
    expect(o.lines[1].label).toBe('Security setting')
    expect(o.lines[1].text).toContain('Only the owner changes the hotspot and developer mode.')
  })
})
