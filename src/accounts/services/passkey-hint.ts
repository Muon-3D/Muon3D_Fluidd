// A preference for ordering the choices only. Never a credential or proof.
const prefix = 'muon.accounts.passkey.'

export function passkeyHere (id?: string): true | undefined {
  try {
    if (id && localStorage.getItem(prefix + id) === 'yes') return true
  } catch { /* Private storage can be unavailable. */ }
}

export function rememberPasskey (id?: string) {
  if (!id || !/^[\w-]+$/.test(id)) return
  try { localStorage.setItem(prefix + id, 'yes') } catch { /* Optional. */ }
}

export function forgetPasskey (id?: string) {
  if (!id) return
  try { localStorage.removeItem(prefix + id) } catch { /* Optional. */ }
}

// This capability describes how get() behaves, not which account has a key.
// Even immediate get() can show UI on a match. Only call it after a tap.
export async function supportsImmediateGet () {
  try {
    const client = window.PublicKeyCredential as typeof PublicKeyCredential & {
      getClientCapabilities?: () => Promise<Record<string, boolean>>
    }
    return (await client?.getClientCapabilities?.())?.immediateGet === true
  } catch { return false }
}
