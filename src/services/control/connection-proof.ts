/**
 * Which connections have shown which printer is at their other end (KAN-13215): marked when the printer said so after
 * that connection opened. A new connection starts unmarked, and an empty id is never a match.
 */
const proven = new WeakMap<object, string>()

export function markProven (connection: object, id: string | null | undefined) {
  if (id) proven.set(connection, id.toLowerCase())
}

export function isProven (connection: object | null | undefined, id: string | null | undefined): boolean {
  return !!connection && !!id && proven.get(connection) === id.toLowerCase()
}
