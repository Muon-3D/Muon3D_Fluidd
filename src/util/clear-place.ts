/** A place on the screen for something that floats, which covers none of what must stay in reach (KAN-13866). */

export interface Box { top: number, bottom: number, left: number, right: number }

/** Between it and everything else. */
const GAP = 8

/**
 * The top edge for a float of `height`, `left` to `right`, inside `room`: at the bottom if that is free, else at the top,
 * else between two of `keep`. Null where there is no place: then it must not be shown.
 */
export function clearPlace (float: { height: number, left: number, right: number }, room: { top: number, bottom: number }, keep: Box[], preferBottom = false): number | null {
  const near = keep.filter(k => k.right > float.left && k.left < float.right)
  const lowest = room.bottom - GAP - float.height
  const highest = room.top + GAP
  const free = (top: number) => top >= highest && top <= lowest && near.every(k => k.bottom + GAP <= top || k.top - GAP >= top + float.height)
  const places = [lowest, highest, ...near.flatMap(k => [k.bottom + GAP, k.top - GAP - float.height])]
  if (preferBottom) places.sort((a, b) => b - a)
  return places.find(free) ?? null
}

/** The emergency stop and what became of it, Pause and Stop print, and what ends a move, wherever they stand on a page. */
const KEEP = ['header-stop', 'estop', 'estop-menu', 'stop-notice', 'job-pause', 'job-stop', 'overview-pause', 'overview-stop', 'printing-now-pause', 'printing-now-stop', 'preview-stop', 'trackpad-stop', 'usb-job-cancel']
  .map(tid => `[data-tid="${tid}"]`).join()

/** The same for `el` on the page as it is now: under the header, over a phone's tab bar. */
export function clearPlaceFor (el: Element): number | null {
  const { left, right, height } = el.getBoundingClientRect()
  // The stack already accounts for the keyboard, tab bar and the stop
  // notice. Keep Reload as close to its bottom edge as possible.
  const stack = el.closest('.message-stack')
  const seen = [...document.querySelectorAll(KEEP)]
    .filter(e => !stack?.contains(e))
    .map(e => e.getBoundingClientRect()).filter(r => r.height > 0)
  const edge = (selector: string) => {
    const r = document.querySelector(selector)?.getBoundingClientRect()
    return r && r.height > 0 ? r : null
  }
  return clearPlace({ height, left, right }, {
    top: Math.max(0, edge('.app-header')?.bottom ?? 0),
    bottom: stack
      ? stack.getBoundingClientRect().bottom + GAP
      : Math.min(window.innerHeight, edge('.app-tab-bar__tabs')?.top ?? Infinity)
  }, seen, !!stack)
}
