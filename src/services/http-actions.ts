/**
 * HTTP actions on their way to a printer (anything that is not a read): a Wi-Fi change, an upload, a settings write.
 * An automatic move to another route waits for none of them to be cut off (KAN-9628).
 */
import type { AxiosInstance } from 'axios'

let inFlight = 0

export const noteAction = (by: 1 | -1) => { inFlight = Math.max(0, inFlight + by) }
export const actionsInFlight = (): number => inFlight

/** Counts an axios client's actions. Add it before the client's other interceptors. */
export function trackActions (client: AxiosInstance) {
  const counted = new WeakSet<object>()
  const done = (config: object | undefined) => {
    if (config && counted.delete(config)) noteAction(-1)
  }
  client.interceptors.request.use(config => {
    if ((config.method ?? 'get').toLowerCase() !== 'get') {
      counted.add(config)
      noteAction(1)
    }
    return config
  })
  client.interceptors.response.use(response => {
    done(response.config)
    return response
  }, error => {
    done(error?.config)
    return Promise.reject(error)
  })
}
