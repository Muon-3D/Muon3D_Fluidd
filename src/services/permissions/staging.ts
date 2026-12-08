import type { PermissionKnob, PermissionSwitch } from './api'

/**
 * Settings > Security keeps the owner's edits staged until Save (KAN-9231):
 * nothing is sent while a row is changed, and Save sends every staged change
 * at once. The printer then asks for its own confirmation on the panel
 * (a 202, see changeOutcome) and applies the change when someone confirms.
 */
export interface Staged {
  knobs: Record<string, string>;
  switches: Record<string, boolean>;
}

export type Change =
  | { kind: 'knob', id: string, value: string }
  | { kind: 'switch', id: string, value: boolean }

export const emptyStaged = (): Staged => ({ knobs: {}, switches: {} })

/** What the printer reports, with the staged edits drawn over it. */
export function withStaged (knobs: PermissionKnob[], staged: Staged): PermissionKnob[] {
  return knobs.map(k => (k.id in staged.knobs ? { ...k, value: staged.knobs[k.id] } : k))
}

/** Stage one knob; staging the printer's own value takes the edit back. */
export function stageKnob (staged: Staged, knobs: PermissionKnob[], id: string, value: string): Staged {
  const current = knobs.find(k => k.id === id)
  if (!current) return staged
  const next = { ...staged.knobs }
  if (value === current.value) delete next[id]
  else next[id] = value
  return { ...staged, knobs: next }
}

export function stageSwitch (staged: Staged, switches: PermissionSwitch[], id: string, value: boolean): Staged {
  const current = switches.find(s => s.id === id)
  if (!current) return staged
  const next = { ...staged.switches }
  if (value === current.value) delete next[id]
  else next[id] = value
  return { ...staged, switches: next }
}

/** The edits that still differ from what the printer reports, in the printer's order. */
export function pendingChanges (knobs: PermissionKnob[], switches: PermissionSwitch[], staged: Staged): Change[] {
  const out: Change[] = []
  for (const k of knobs) if (k.id in staged.knobs && staged.knobs[k.id] !== k.value && !k.readOnly) out.push({ kind: 'knob', id: k.id, value: staged.knobs[k.id] })
  for (const s of switches) if (s.id in staged.switches && staged.switches[s.id] !== s.value && !s.readOnly) out.push({ kind: 'switch', id: s.id, value: staged.switches[s.id] })
  return out
}

/** Every change is what the printer now reports: the panel confirmed them all. */
export function allApplied (knobs: PermissionKnob[], switches: PermissionSwitch[], changes: Change[]): boolean {
  return changes.every(c => c.kind === 'knob'
    ? knobs.find(k => k.id === c.id)?.value === c.value
    : switches.find(s => s.id === c.id)?.value === c.value)
}
