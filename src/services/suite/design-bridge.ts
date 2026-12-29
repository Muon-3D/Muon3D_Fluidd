import Vue from 'vue'
import { DESIGN_URL } from './design-link'

// What passes between Control and the Design it frames, besides the stop keys (KAN-14840). The exact origin, the frame's
// own window, a version and a shape, checked here and in Design. Only a design's id or its shape crosses, never a
// printer's address or key, and nothing here slices, prints or moves anything.

export const PART_LIMIT = 64 * 1024 * 1024
export const TOO_LARGE = 'This part is larger than 64 MiB, the most Slice takes from here. Download it from Design instead.'
const PART = /^[A-Za-z0-9-]{1,64}$/

export type DesignMessage =
  | { type: 'part', part: string, name: string, bytes: ArrayBuffer }
  | { type: 'refused', message: string }
  | { type: 'state', unsaved: boolean, part: string | null }

export function readDesignMessage (event: MessageEvent, frame: Window | null | undefined): DesignMessage | null {
  if (!frame || event.source !== frame || event.origin !== new URL(DESIGN_URL).origin) return null
  const data = event.data
  if (!data || typeof data !== 'object' || data.v !== 1) return null
  if (data.type === 'muon3d.design.state') {
    if (typeof data.unsaved !== 'boolean' || (data.part !== null && !PART.test(data.part))) return null
    return { type: 'state', unsaved: data.unsaved, part: data.part }
  }
  if (data.type !== 'muon3d.design.part') return null
  const { part, name, bytes } = data
  if (typeof part !== 'string' || !PART.test(part) || !(bytes instanceof ArrayBuffer) || bytes.byteLength === 0) return null
  if (typeof name !== 'string' || name.length > 120 || !/^[^/\\\p{Cc}]+\.3mf$/iu.test(name)) return null
  if (bytes.byteLength > PART_LIMIT) return { type: 'refused', message: TOO_LARGE }
  return { type: 'part', part, name, bytes }
}

export function toDesign (frame: Window, type: 'theme' | 'printer' | 'open' | 'taken', data: Record<string, unknown>) {
  frame.postMessage({ type: `muon3d.control.${type}`, v: 1, ...data }, new URL(DESIGN_URL).origin)
}

/**
 * What outlives the Design frame: the design on screen, whether it is saved, the one last handed to Slice and a request
 * to open one again.
 */
export const designWork = Vue.observable({
  part: null as string | null,
  unsaved: false,
  sliced: null as { part: string, name: string } | null,
  open: null as string | null
})
