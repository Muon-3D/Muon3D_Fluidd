/** Display evidence only. A reported plate always wins over the open sensor reading. */
export function plateState (printer: Record<string, any>, m1: boolean, temperature?: number | null): 'on' | 'off' | 'unknown' | 'unsensed' {
  const plate = printer.m1_machine?.conditions?.plate
  if (plate === 'present') return 'on'
  if (plate === 'absent') return 'off'
  if (plate != null && plate !== 'none') return 'unknown'
  const removed = printer.bed_removal_detector?.bedRemoved
  if (typeof removed === 'boolean') return removed ? 'off' : 'on'
  return m1 && typeof temperature === 'number' && Number.isFinite(temperature) && temperature <= -20 ? 'off' : 'unsensed'
}
