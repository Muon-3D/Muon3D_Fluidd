/** The desktop profile writes the purge into the file. Recognise its first pass, never a later layer. */
export function firstPass (x: number, y: number, toX: number, toY: number, z: number): boolean {
  return x === 199 && toX === 139 && Math.abs(y - 0.9) < 0.001 && Math.abs(toY - y) < 0.001 && Math.abs(z - 0.9) < 0.001
}

export function onStrip (x: number, y: number, z: number): boolean {
  return x >= 135 && x <= 200 && y >= 0 && y <= 7 && Math.abs(z - 0.9) <= 0.2
}

/** The two wide passes and their turn, then the thin lanes. */
export function stripSize (y: number): [number, number] {
  return [y <= 2.5 ? 1.6 : 1, 0.9]
}

/** Only allocate dimensions for the prefix, even on a file of a million lines. */
export function stripSizes (p: Float32Array): Float32Array | undefined {
  if (!firstPass(p[0], p[1], p[3], p[4], p[5])) return
  const sizes: number[] = []
  for (let i = 0; i < p.length; i += 6) {
    const [x, y, z] = [p[i + 3], p[i + 4], p[i + 5]]
    if (!onStrip(x, y, z) || Math.abs(z - 0.9) > 0.001) break
    sizes.push(...stripSize(y))
    if (x === 199 && Math.abs(y - 6.8) < 0.001) break
  }
  return new Float32Array(sizes)
}
