/**
 * The way to the System page from the start-up code (KAN-15204): lead.ts, fetched at the press. Its own file, so that
 * press.ts, which lead.ts imports, loads nothing (no circle between them).
 */
import type VueRouter from 'vue-router'
import { leadPress, type LeadPress } from './press'
import { SYSTEM_NOT_OPENED, type RestartRowId } from './restart'

/**
 * `leadToSystem`, loaded at the press. The press is taken before the load starts, so a stop pressed while it loads still
 * calls it off. A file that can't be fetched is said (SYSTEM_NOT_OPENED, as the caller says any other reason): nothing is
 * asked for and nothing is sent.
 */
export async function leadLater (
  router: VueRouter,
  apiUrl: unknown,
  row: RestartRowId,
  go?: (path: string) => Promise<unknown>,
  given?: LeadPress
): Promise<string> {
  const press = given ?? leadPress(apiUrl)
  let lead: typeof import('./lead')
  try {
    lead = await import('./lead')
  } catch {
    press.letGo()
    return SYSTEM_NOT_OPENED
  }
  return lead.leadToSystem(router, apiUrl, row, go, press)
}
