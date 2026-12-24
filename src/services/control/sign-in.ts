import { httpClientActions } from '@/api/httpClientActions'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { allowsCredentialsTo } from '@/services/printer-credentials'

/**
 * What the page's own HTTP client already sends to `apiUrl`, and nothing for any other address (KAN-13215): no sign-in
 * goes anywhere new. Who is asked there, and the stop's own request, carry it.
 */
export function signInFor (apiUrl: string): Record<string, string> | undefined {
  try {
    if (httpClientActions.defaults.baseURL !== apiUrl || printerTransportBinding.remote || !allowsCredentialsTo(apiUrl)) return undefined
    const common = (httpClientActions.defaults.headers?.common ?? {}) as Record<string, unknown>
    const headers = Object.fromEntries(['Authorization', 'X-Api-Key'].flatMap(name => typeof common[name] === 'string' ? [[name, common[name] as string]] : []))
    return Object.keys(headers).length ? headers : undefined
  } catch {
    // No HTTP client yet: never a reason for a stop not to go.
    return undefined
  }
}
