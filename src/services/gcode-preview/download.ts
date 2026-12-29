// The file pickers and the live view share one preview per store. Only
// the current owner may cancel it on leaving.
const active = new WeakMap<object, { owner: object, request: AbortController }>()

export function cancelDownload (state: object, owner?: object) {
  const download = active.get(state)
  if (!download || (owner && download.owner !== owner)) return
  active.delete(state)
  download.request.abort()
}

export function downloading (state: object) {
  return active.has(state)
}

export function beginDownload (state: object, owner: object) {
  cancelDownload(state)
  const request = new AbortController()
  active.set(state, { owner, request })
  return {
    request,
    finish () {
      if (active.get(state)?.request === request) active.delete(state)
    }
  }
}
