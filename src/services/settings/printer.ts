import { effectScope, shallowRef, watch } from 'vue'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { cloudState } from '@/services/muon-cloud/state'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { entryAt } from '@/store/config/entry-at'
import type { InstanceConfig } from '@/store/config/types'

interface Store {
  state?: { config?: { apiUrl?: string, instances?: Pick<InstanceConfig, 'apiUrl' | 'active' | 'endpointId'>[] } }
}

function selection (store: Store) {
  const config = store.state?.config
  const url = config?.apiUrl
  const managed = isManagedApiUrl(url)
  // Discovery publishes the same Iroh EndpointId as the account directory.
  // The address only locates the active record (two printers can share it).
  const id = managed ? cloudState.activePrinterId : url && entryAt(config?.instances, url)?.endpointId
  return {
    endpointId: id?.toLowerCase() || null,
    managed,
    remote: printerTransportBinding.remote,
    // Older printers have no identity. Invalidate on route changes without
    // assigning them an address-based identity.
    unidentifiedRoute: id ? undefined : url
  }
}

function track (store: Store) {
  const started = Date.now()
  let generation = 0
  function snapshot (endpointId: string | null) {
    const version = ++generation
    return {
      endpointId,
      generation: version,
      // A queued install can outlive this page only with an EndpointId.
      storageKey: endpointId ?? `unknown-${started}-${version}`,
      key: `${endpointId ?? 'unknown'}:${version}`,
      current: () => generation === version
    }
  }
  const active = shallowRef(snapshot(selection(store).endpointId))
  // Outlive the first card that asks. Synchronous invalidation catches A-B-A
  // even if Vue batches both switches into a single render.
  effectScope(true).run(() => watch(() => selection(store), (next, prev) => {
    if (next.endpointId !== prev.endpointId || next.managed !== prev.managed ||
        next.remote !== prev.remote || next.unidentifiedRoute !== prev.unidentifiedRoute) {
      active.value = snapshot(next.endpointId)
    }
  }, { flush: 'sync' }))
  return active
}

const sessions = new WeakMap<Store, ReturnType<typeof track>>()

const detached: Store = {}

export function settingsPrinter (store: Store = detached) {
  let session = sessions.get(store)
  if (!session) {
    session = track(store)
    sessions.set(store, session)
  }
  return session.value
}

/** Permission checks wait for a selection. An empty route has no printer to ask. */
export function selectedSettingsKey (store: Store = detached): string | null {
  return store.state?.config?.apiUrl ? settingsPrinter(store).key : null
}
