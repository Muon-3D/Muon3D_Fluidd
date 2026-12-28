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
