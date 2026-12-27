import { NAME, paintPlate, PLATE, SIGN, WORDS } from '../plate-print'

/** A pen that keeps what it was asked: where each word was put and how it was stretched. */
function pen () {
  const words: Array<{ text: string, x: number, z: number, wide: number, tall: number }> = []
  let m = [1, 0, 0, 1, 0, 0]
  const own = {
    setTransform: (...t: number[]) => { m = t },
    measureText: (text: string) => ({ width: text.length * 11 }),
    fillText: (text: string) => { words.push({ text, x: m[4], z: m[5], wide: text.length * 11 * m[0], tall: 20 * 0.71 * m[3] }) }
  }
  return { words, pen: new Proxy(own, { get: (o, k) => k in o ? o[k as keyof typeof o] : () => {}, set: () => true }) as unknown as CanvasRenderingContext2D }
}

describe('what is printed on the plate', () => {
  beforeAll(() => { vi.stubGlobal('Path2D', class {}) })
  afterAll(() => { vi.unstubAllGlobals() })

  it('stands where it does on a real one, to be read from above, whatever font this computer has', () => {
    const { words, pen: p } = pen()
    paintPlate(p, 2000)
    expect(words.map(w => w.text)).toEqual(WORDS.map(w => w.text))
    // 2000 points for 200 mm across, and for 180 mm to the front.
    words.forEach(({ x, z, wide, tall }, i) => {
      const { x: [from, to], z: middle, high } = WORDS[i]
      expect(x / 10).toBeCloseTo(from)
      expect(wide / 10).toBeCloseTo(to - from)
      expect(z / 2000 * 180 - high / 2).toBeCloseTo(middle)
      expect(tall / 2000 * 180).toBeCloseTo(high)
    })
  })

  it('says SAFETY, and is all on the plate, clear of its round edge', () => {
    expect(WORDS.map(w => w.text)).toContain('SAFETY GLASS')
    for (const { x, z, high } of WORDS) {
      expect(Math.min(x[0], PLATE.across - x[1])).toBeGreaterThan(8)
      expect(Math.min(z - high / 2, PLATE.deep - z - high / 2)).toBeGreaterThan(2)
    }
  })

  it('has the name in the middle of the plate and the sign for heat at its front', () => {
    expect((NAME.x[0] + NAME.x[1]) / 2).toBeCloseTo(PLATE.across / 2, -1)
    expect((NAME.z[0] + NAME.z[1]) / 2).toBeCloseTo(PLATE.deep / 2, -1)
    // The wordmark's own box is 922 by 129.
    expect((NAME.x[1] - NAME.x[0]) / (NAME.z[1] - NAME.z[0])).toBeCloseTo(922 / 129, 1)
    expect(SIGN.z[1]).toBeLessThan(WORDS.find(w => w.text === 'CAUTION')!.z - 1)
  })
})
