/**
 * The stage's new look (Jack, 25 Dec) is a trial: off unless asked for with ?m1look=new, or localStorage m1look = new.
 * ?m1soft=1 draws it as a computer without a graphics chip does, 0 as one with; else the browser says.
 */
function asked (name: string): string | null {
  try {
    return new URLSearchParams(location.search).get(name) ?? localStorage.getItem(name)
  } catch {
    return null
  }
}
export const newLook = (): boolean => asked('m1look') === 'new'
export function softChoice (): boolean | null {
  const v = asked('m1soft')
  return v === '1' ? true : v === '0' ? false : null
}
