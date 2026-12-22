/**
 * HTTP actions on their way to a printer (anything that is not a read): a Wi-Fi change, an upload, a settings write.
 * An automatic move to another route waits for none of them to be cut off (KAN-9628).
 */
import axios, { type AxiosInstance } from 'axios'

let inFlight = 0

export const noteAction = (by: 1 | -1) => { inFlight = Math.max(0, inFlight + by) }
export const actionsInFlight = (): number => inFlight

/**
 * Counts an axios client's actions. Add it before the client's other interceptors, so it wraps the adapter they chose:
 * the count comes down in a `finally`, since a cut or aborted transport request throws an error that names no request.
 */
export function trackActions (client: AxiosInstance) {
  client.interceptors.request.use(config => {
    if ((config.method ?? 'get').toLowerCase() === 'get') return config
    const send = axios.getAdapter(config.adapter ?? client.defaults.adapter!)
    config.adapter = async request => {
      noteAction(1)
      try {
        return await send(request)
      } finally {
        noteAction(-1)
      }
    }
    return config
  })
}
