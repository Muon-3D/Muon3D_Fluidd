/**
 * A stop, cancel or pause pressed while a start is still being checked ends
 * that start (KAN-13311). This only counts the presses, at the places they
 * leave Control; the start check (guard.ts) compares the count before it sends
 * anything. A press is never delayed by it. Counted for all printers: ending
 * one start too many is the harmless way round. No imports, so every
 * transport can use it.
 */
let presses = 0

export const notePrintInterrupted = () => { presses++ }

export const interruptMark = () => presses

const METHODS = ['printer.emergency_stop', 'printer.print.cancel', 'printer.print.pause', 'server.job_queue.pause']
const SCRIPT = /^\s*(N\d+\s*)?(M\s*112|M\s*25|M\s*524|PAUSE|CANCEL_PRINT)\b/mi

/** A request on the printer's socket, counted when it stops, cancels or pauses. */
export function noteSocketRequest (method: string, params?: unknown) {
  const script = method === 'printer.gcode.script' ? (params as { script?: unknown } | undefined)?.script : undefined
  if (METHODS.includes(method) || (typeof script === 'string' && SCRIPT.test(script))) notePrintInterrupted()
}

/** The same for a request over HTTP. */
export function noteHttpRequest (url: string) {
  if (/\/printer\/(print\/(cancel|pause)|emergency_stop)|\/server\/job_queue\/pause/.test(url)) notePrintInterrupted()
}
