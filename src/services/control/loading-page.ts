import { onScopeDispose, ref, watchEffect } from 'vue'
import { nameOnPage, printerOnPage, printerPagesState, unsavedFor } from '@/services/printer-pages'
import { routedFromSetup, takeSetupPage } from '@/services/muon-setup/page-from-setup'

const WAIT_MS = 20_000
export const stopHidden = ref(false)

export function showStop () {
  stopHidden.value = false
}

/** A banner or dialog can already be visible when another printer starts loading. */
export function showStopWhen (visible: () => boolean) {
  watchEffect(() => {
    if (stopHidden.value && visible()) showStop()
  })
}

function identity (slug: string) {
  const names = [slug]
  for (const [before, after] of Object.entries(printerPagesState.aliases)) {
    if (before === slug || after === slug) names.push(before, after)
  }
  try {
    const target = printerOnPage(slug)
    if (target) names.push(target.slug)
    const name = target?.kind === 'local' ? target.instance.name : nameOnPage(slug)
    if (name) names.push(name)
    const id = target?.kind === 'local'
      ? target.instance.endpointId
      : target?.kind === 'cloud' ? target.printerId : unsavedFor(slug)?.id
    return { names, id: id?.toLowerCase(), known: !!target || !!id }
  } catch {
    return { names, id: undefined, known: false }
  }
}

export function watchLoadingPage (page: () => { slug?: string, setup: boolean, loading: boolean }) {
  const names = new Set<string>()
  const ids = new Set<string>()
  let previous: ReturnType<typeof page> | undefined
  let known = false
  let fromSetup = takeSetupPage()
  let deadline = 0
  let timer: ReturnType<typeof setTimeout>

  function checkTime () {
    if (Date.now() >= deadline) showStop()
  }

  watchEffect(() => {
    const last = previous
    previous = page()
    const { slug, loading } = previous
    if (!slug) return
    const printer = identity(slug)
    // Only navigation starts another wait. Discovery can add names and ids at any time.
    const different = slug !== last?.slug && known && printer.known &&
      !printer.names.some(name => names.has(name)) && !(printer.id && ids.has(printer.id))
    const hide = loading && !fromSetup && !last?.setup && !routedFromSetup(slug)
    if (!names.size || different) {
      names.clear()
      ids.clear()
      clearTimeout(timer)
      deadline = Date.now() + WAIT_MS
      stopHidden.value = hide
      if (hide) timer = setTimeout(showStop, WAIT_MS)
    }
    printer.names.forEach(name => names.add(name))
    if (printer.id) ids.add(printer.id)
    known = printer.known
    if (!hide) showStop()
    fromSetup = false
    checkTime()
  })

  document.addEventListener('visibilitychange', checkTime)
  onScopeDispose(() => {
    document.removeEventListener('visibilitychange', checkTime)
    clearTimeout(timer)
    showStop()
  })
}
