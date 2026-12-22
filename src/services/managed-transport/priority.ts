/**
 * What must go first over a printer session (KAN-9628): the emergency stop, a print start, an upload. While any of them
 * is under way, the camera asks for no new picture. Nothing here delays anything: it only holds the camera back.
 */

/** How long a command sent over the socket holds the camera: its answer is not followed here. */
export const SOCKET_HOLD_MS = 5_000

let held = 0
const waiting = new Set<() => void>()

export const camerasHeld = (): boolean => held > 0

/** Holds the camera back until the returned function is called (once). */
export function holdCameras (): () => void {
  held += 1
  let done = false
  return () => {
    if (done) return
    done = true
    held -= 1
    if (held) return
    for (const wake of [...waiting]) {
      waiting.delete(wake)
      wake()
    }
  }
}

/** Calls `wake` once, when nothing holds the camera any more. Returns a way to stop waiting. */
export function onCamerasReleased (wake: () => void): () => void {
  waiting.add(wake)
  return () => { waiting.delete(wake) }
}

const PRIORITY_PATHS = ['/printer/emergency_stop', '/printer/print/start', '/server/files/upload']

export const isPriorityPath = (path: string): boolean => PRIORITY_PATHS.includes(path.split('?')[0])

/** A JSON-RPC message that stops the printer or starts a print. */
export const isPriorityMessage = (data: string): boolean =>
  /"printer\.(emergency_stop|print\.start)"|\bM112\b/.test(data)
