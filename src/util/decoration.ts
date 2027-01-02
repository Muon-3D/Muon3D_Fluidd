/**
 * Files that only decorate a page, such as the moving pictures on the cards of All printers. When one can't be fetched the
 * page goes on without it. No stale-file recovery then: its reload would close an open menu, with the emergency stop in it.
 */
const asked = new Set<string>()

/** `name` is the file's own name in the build, before its hash. A failure still reaches the caller. */
export async function loadDecoration<T> (name: string | string[], load: () => Promise<T>): Promise<T> {
  const names = Array.isArray(name) ? name : [name]
  names.forEach(file => asked.add(file))
  try {
    return await load()
  } finally {
    names.forEach(file => asked.delete(file))
  }
}

/** Whether the file that failed is one of these. Safari names no file; then it is taken for one only while one is asked for. */
export function isDecoration (error: unknown): boolean {
  if (!asked.size) return false
  const file = /\/([^/?#\s]+)\.(?:js|css)\b/.exec(String((error as Error | undefined)?.message ?? ''))?.[1]
  return !file || [...asked].some(name => file.startsWith(`${name}-`))
}
