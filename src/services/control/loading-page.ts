import { nextTick, onScopeDispose, watch } from 'vue'
import { printerOnPage, printerPagesState, unsavedFor } from '@/services/printer-pages'

function printerIdentity (slug: string) {
  const names = [slug]
  const aliases = printerPagesState.aliases
  if (aliases[slug]) names.push(aliases[slug])
  for (const alias in aliases) {
    if (aliases[alias] === slug) names.push(alias)
  }
  try {
    const target = printerOnPage(slug)
    if (target) names.push(target.slug)
    if (target?.kind === 'local') names.push(target.instance.apiUrl.replace(/\/+$/, '').toLowerCase())
    const id = target?.kind === 'local'
      ? target.instance.endpointId
      : target?.kind === 'cloud' ? target.printerId : unsavedFor(slug)?.id
    return { names, id: id?.toLowerCase() }
  } catch {
    // Damaged saved data must not prevent the route's timer from starting.
    return { names, id: undefined }
  }
}

interface Page {
  slug: string
  loading: boolean
}

export function watchLoadingPage (page: () => Page | null, hide: (hidden: boolean) => void, fromSetup: string | null) {
  const visit = new Set(fromSetup ? [fromSetup] : [])
  let printerId: string | undefined
  let shown = !!fromSetup
  let timer: ReturnType<typeof setTimeout> | undefined

  function show () {
    clearTimeout(timer)
    timer = undefined
    shown = true
    hide(false)
  }

  watch(() => {
    const current = page()
    return current && { ...current, ...printerIdentity(current.slug) }
  }, (current, _, cleanup) => {
    const same = current && (printerId && current.id
      ? printerId === current.id
      : current.names.some(name => visit.has(name)))
    if (!same) {
      printerId = undefined
      clearTimeout(timer)
      timer = undefined
      visit.clear()
      shown = false
    }
    if (!current) return
    printerId ??= current.id
    current.names.forEach(name => visit.add(name))
    if (shown) return hide(false)
    hide(current.loading)
    if (!timer) timer = setTimeout(show, 20_000)
    // The screens in the layout's slots can report their state after the parent renders.
    // Only remember a visible stop once that handover has finished.
    if (!current.loading) {
      let cancelled = false
      cleanup(() => { cancelled = true })
      nextTick(() => { if (!cancelled && page()?.loading === false) show() })
    }
  }, { flush: 'post' })

  onScopeDispose(() => clearTimeout(timer))
  // Bluetooth can replace an unsaved name with a slug that shares no other identifier.
  return (slug: string) => { visit.add(slug) }
}
