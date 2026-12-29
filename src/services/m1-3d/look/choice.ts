/**
 * How the live M1 is drawn, for trying and measuring by hand: in the address, or in local storage.
 * ?m1soft=1 draws it as a computer without a graphics chip does, 0 as one with; else the browser says.
 * ?m1worker=0 draws it on the page's own thread, as in a browser whose workers have no canvas.
 */
function asked (name: string): string | null {
  try {
    return new URLSearchParams(location.search).get(name) ?? localStorage.getItem(name)
  } catch {
    return null
  }
}

/**
 * Whether a worker draws. Not in Safari: there a worker's picture never reached the page when its canvas was made before it
 * was put in (25 Dec 2026, WebKit 2388). Apple's devices all have a graphics chip, so the page has little to do there.
 */
export function workerDraws (): boolean {
  if (typeof OffscreenCanvas === 'undefined' || typeof HTMLCanvasElement.prototype.transferControlToOffscreen !== 'function') return false
  const v = asked('m1worker')
  return v ? v !== '0' : !/^Apple/.test(navigator.vendor ?? '')
}

export function softChoice (): boolean | null {
  const v = asked('m1soft')
  return v === '1' ? true : v === '0' ? false : null
}

/** ?m1cut=0 or 1: the machine alone before black or white, for pictures of it without its studio (tools/m1-stage-stills.mjs). */
export function cutChoice (): number | undefined {
  const v = asked('m1cut')
  return v === '0' || v === '1' ? Number(v) : undefined
}

/**
 * ?m1key=1.8,5: so many times the main light, and the soft one from the front, on the machine and not on what is behind it, for
 * the same pictures.
 */
export function keyChoice (): [number, number] | undefined {
  const [key, front = 1] = (asked('m1key') ?? '').split(',').map(Number)
  return key > 0 && key <= 3 && front >= 0 && front <= 12 ? [key, front] : undefined
}
