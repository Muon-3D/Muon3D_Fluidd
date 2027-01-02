export type HealthTone = 'ok' | 'warn' | 'err' | 'off'

export interface HealthRow {
  id: 'klipper' | 'mcu' | 'heaters' | 'bedMesh' | 'storage';
  /** A FrameIcon name. */
  icon: string;
  title: string;
  /** The reading behind the verdict. */
  sub: string;
  tone: HealthTone;
  /** The verdict in a word. */
  pill: string;
}

/** How many rows want a look. */
export function attentionCount (rows: HealthRow[]): number {
  return rows.filter(r => r.tone === 'warn' || r.tone === 'err').length
}

/** The line under the page title: how the printer stands, and when a check last ran here. */
export function healthSummary (name: string, rows: HealthRow[], lastRun: number | null, now: number): string {
  const count = attentionCount(rows)
  const state = count === 0 ? `${name} is in good shape` : count === 1 ? `${name} has 1 thing to look at` : `${name} has ${count} things to look at`
  if (!lastRun) return `${state} · no check run from here yet`
  const days = Math.floor((now - lastRun) / 86_400_000)
  return `${state} · last check ${days < 1 ? 'today' : days < 2 ? 'yesterday' : `${days} days ago`}`
}
