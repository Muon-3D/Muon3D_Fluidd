import { describe, expect, it } from 'vitest'
import { PREVIEW_BG_DARK, PREVIEW_BG_LIGHT, stageColours } from '../stage-colours'

describe('the 3D preview backdrop matches the Muon slicer', () => {
  it('uses the slicer colours as the documented values', () => {
    expect(PREVIEW_BG_DARK).toBe('#101719')
    expect(PREVIEW_BG_LIGHT).toBe('#eef2f2')
  })

  it('is flat: all three stops are the theme colour', () => {
    const el = document.createElement('div')
    el.style.setProperty('--m3d-preview-bg', ' #101719 ')
    document.body.appendChild(el)
    expect(stageColours(el)).toEqual(['#101719', '#101719', '#101719'])
    el.remove()
  })

  it('falls back to the slicer light colour without a theme', () => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    expect(stageColours(el)).toEqual([PREVIEW_BG_LIGHT, PREVIEW_BG_LIGHT, PREVIEW_BG_LIGHT])
    el.remove()
  })

  it('muon3d.scss defines both themes with the slicer colours', async () => {
    const { readFileSync } = await import('node:fs')
    const css = readFileSync('src/scss/muon3d.scss', 'latin1')
    expect(css).toMatch(/theme--dark[\s\S]*?--m3d-preview-bg:\s*#101719;/)
    expect(css).toMatch(/theme--light[\s\S]*?--m3d-preview-bg:\s*#eef2f2;/)
  })
})
