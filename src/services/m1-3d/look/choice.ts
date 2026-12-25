/**
 * The stage's new look (Jack, 25 Dec) is a trial: off unless asked for with ?m1look=new, or localStorage m1look = new.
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
export const newLook = (): boolean => asked('m1look') === 'new'
/**
 * Whether a worker draws. Not in Safari: there a worker's picture never reached the page when its canvas was made before it
 * was put in (25 Dec, WebKit 2388). Apple's devices all have a graphics chip, so the page has little to do there.
 */
export function workerChoice (): boolean {
  const v = asked('m1worker')
  return v ? v !== '0' : !/^Apple/.test(navigator.vendor ?? '')
}
export function softChoice (): boolean | null {
  const v = asked('m1soft')
  return v === '1' ? true : v === '0' ? false : null
}
