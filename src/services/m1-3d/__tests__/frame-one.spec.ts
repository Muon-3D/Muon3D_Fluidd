import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FRAME_ONE_MANIFEST, frameOneFor } from '../frame-one'

const assets = resolve(__dirname, '../../../assets/m1')

describe('the live M1\'s first frame (KAN-2126)', () => {
  it('was rendered from the model that ships: regenerate with `npm run m1:placeholder` when the GLB changes', () => {
    const model = createHash('sha256').update(readFileSync(resolve(assets, 'm1-accurate.glb'))).digest('hex')
    expect(FRAME_ONE_MANIFEST.model, 'm1-accurate.glb changed: run `npm run m1:placeholder` and commit the new frames').toBe(model)
  })

  it('has both renders on disk, at the sizes the manifest says', () => {
    for (const r of Object.values(FRAME_ONE_MANIFEST.renders)) {
      const file = resolve(assets, r.file)
      expect(existsSync(file), r.file).toBe(true)
      // A JPEG's SOF0/SOF2 frame header holds its pixel size: it must be the stage's size at the render's pixel ratio.
      const b = readFileSync(file)
      let i = 2
      let size: [number, number] | null = null
      while (i < b.length) {
        const marker = b.readUInt16BE(i)
        const len = b.readUInt16BE(i + 2)
        if (marker === 0xffc0 || marker === 0xffc2) { size = [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; break }
        i += 2 + len
      }
      expect(size).toEqual([Math.round(r.width * r.dpr), Math.round(r.height * r.dpr)])
    }
  })

  it('picks the render nearest the stage's shape, in the theme asked', () => {
    const r = FRAME_ONE_MANIFEST.renders
    for (const theme of ['dark', 'light'] as const) {
      const wide = r[`wide-${theme}`]
      const tall = r[`tall-${theme}`]
      expect(frameOneFor(wide.width, wide.height, theme).width).toBe(wide.width)
      expect(frameOneFor(tall.width, tall.height, theme).width).toBe(tall.width)
      expect(frameOneFor(wide.width * 1.5, wide.height, theme).width).toBe(wide.width)
      expect(frameOneFor(tall.width, tall.height * 1.3, theme).width).toBe(tall.width)
      expect(frameOneFor(0, 0, theme).width).toBe(wide.width)
    }
    expect(frameOneFor(10, 10, 'light').src).not.toBe(frameOneFor(10, 10, 'dark').src)
  })
})
