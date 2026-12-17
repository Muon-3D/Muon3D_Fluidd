/** HTTPS and browser loopback only. The printer's open HTTP page needs no credentials. */
export function allowsCredentials (location = globalThis.location): boolean {
  return !location || location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
}

function removeMatching (store: Storage, pattern: RegExp) {
  for (let i = store.length - 1; i >= 0; i--) {
    const key = store.key(i)
    if (key && pattern.test(key)) store.removeItem(key)
  }
}

export function scrubPrinterCredentials () {
  if (allowsCredentials()) return
  // A denied storage API must not prevent cleanup of another store or offline setup.
  try { removeMatching(localStorage, /^(?:user|refresh)-token-(?:[a-f0-9]{32})?$/i) } catch { /* blocked */ }
  try {
    removeMatching(sessionStorage, /^muon3d\.foreign\.secret\.|^muon\.slice\.sign-in$|^muon3d-web-slicer:sign-in(?:-answer)?$/)
  } catch { /* blocked */ }
}
