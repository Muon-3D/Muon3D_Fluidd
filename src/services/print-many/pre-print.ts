import { savedMaterialName } from '@/services/control/model'
import { readFilamentRecord } from '@/services/control/filament-record'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import {
  evaluatePrePrint, firstUnchecked, prePrintFacts, prePrintRequirements, type PrePrintCheck
} from '@/services/slicer-bridge/vendor/printer-client/check/prePrint'
import { printAccess } from './access'
import { resolveRoute, type PrintRoute, type PrintRouteKind, type ResolveRouteDeps } from './route'

/** The sliced file under review. Declared here, not taken from send.ts, which imports this file. */
export interface ReviewedJob {
  bytes: Uint8Array | ArrayBuffer;
  name?: string;
  checksum?: string;
  intent?: string;
}

/** How to reach the printer: the part of send.ts's SendDeps a review uses. */
export interface ReviewDeps {
  resolveRoute?: (entry: DirectoryEntry) => PrintRoute | Promise<PrintRoute>;
  routeDeps?: ResolveRouteDeps;
}

const STATUS = '/printer/objects/query?webhooks&print_stats=state&toolhead=axis_minimum,axis_maximum&gcode_move=homing_origin&configfile=settings&save_variables=variables&filament_switch_sensor%20filament_sensor_toolhead=filament_detected'
const READ_MS = 8_000
const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const result = (value: unknown) => asRecord(asRecord(value).result ?? value)

type Confirmations = Partial<Record<PrePrintCheck['id'], string>>

export interface PrePrintApproval {
  target: string;
  checksum: string;
  route: PrintRouteKind;
  confirmations: Confirmations;
  spoolId: number | null;
}

export interface PrePrintReview {
  checks: PrePrintCheck[];
  route: PrintRouteKind;
  spoolId: number | null;
}

async function readSpool (route: PrintRoute, signal?: AbortSignal): Promise<unknown> {
  try {
    const selected = await route.request('GET', '/server/spoolman/spool_id', undefined, undefined, READ_MS, signal)
    const id = result(selected.json).spool_id
    if (selected.status !== 200 || typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return null
    const answer = await route.request('POST', '/server/spoolman/proxy', {
      contentType: 'application/json',
      bytes: JSON.stringify({ request_method: 'GET', path: `/v1/spool/${id}`, use_v2_response: true })
    }, undefined, READ_MS, signal)
    if (answer.status !== 200) return { id }
    const response = result(answer.json)
    const spool = asRecord(response.response ?? response)
    return spool.id === id ? spool : { id }
  } catch {
    return null
  }
}

export async function reviewOnRoute (route: PrintRoute, job: ReviewedJob, signal?: AbortSignal): Promise<PrePrintReview> {
  const bytes = job.bytes instanceof Uint8Array ? job.bytes : new Uint8Array(job.bytes)
  const requirements = await prePrintRequirements(bytes)
  const answer = await route.request('GET', STATUS, undefined, undefined, READ_MS, signal)
  const status = asRecord(result(answer.json).status)
  const spool = answer.status === 200 ? await readSpool(route, signal) : null
  const facts = prePrintFacts(status, spool, answer.status === 200)
  const variables = asRecord(status.save_variables).variables
  const filament = readFilamentRecord(variables)
  if (filament?.loaded === false) facts.loaded = false
  else if (filament?.loaded === true && facts.loaded === null) facts.loaded = true
  const saved = savedMaterialName(variables)
  if (saved) {
    if (facts.material && facts.material.trim().toUpperCase() !== saved.trim().toUpperCase()) {
      // A saved loaded material disagrees with Spoolman. Its weight can't verify this spool.
      facts.grams = null
    }
    facts.material = saved
  }
  return { checks: evaluatePrePrint(requirements, facts), route: route.kind, spoolId: facts.spoolId }
}

export async function reviewPrePrint (entry: DirectoryEntry, job: ReviewedJob, deps: ReviewDeps, signal: AbortSignal): Promise<PrePrintReview> {
  const access = printAccess(entry)
  if (!access.ok) throw new Error(access.reason ?? 'Print access is unavailable.')
  const route = await (deps.resolveRoute ? deps.resolveRoute(entry) : resolveRoute(entry, deps.routeDeps ?? {}))
  if (signal.aborted) throw new Error('The pre-print check was cancelled.')
  return reviewOnRoute(route, job, signal)
}

export function printReviewProblem (review: PrePrintReview, approval: PrePrintApproval): string | null {
  if (review.route !== approval.route || review.spoolId !== approval.spoolId) return 'The connection or spool changed. Run the pre-print checks again.'
  const missing = firstUnchecked(review.checks, approval.confirmations)
  return missing ? `${missing.label}. ${missing.evidence} ${missing.fix}` : null
}
