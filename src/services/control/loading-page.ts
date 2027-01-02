import { onScopeDispose, ref, watch } from 'vue'
import { printerOnPage, printerPagesState, unsavedFor } from '@/services/printer-pages'
import { takeSetupPage } from '@/services/muon-setup/page-from-setup'

const WAIT_MS = 20_000
export const stopHidden = ref(false)

export function showStop () {
  stopHidden.value = false
}

function identity (slug: string) {
  const names = [slug]
  for (const [before, after] of Object.entries(printerPagesState.aliases)) {
    if (before === slug || after === slug) names.push(before, after)
  }
  try {
    const target = printerOnPage(slug)
    if (target) names.push(target.slug)
    if (target?.kind === 'local' && target.instance.name) names.push(target.instance.name)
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
  let id: string | undefined
  let known = false
  let fromSetup = takeSetupPage()
  let deadline = 0
  let timer: ReturnType<typeof setTimeout>

  function checkTime () {
    if (Date.now() >= deadline) showStop()
  }

  watch(() => {
    const current = page()
    return { ...current, printer: current.slug && identity(current.slug) }
  }, ({ printer, loading }, previous) => {
    if (!printer) return
    // A replacement may have no identity yet. Only a different known printer gets a new wait.
    const different = id && printer.id
      ? id !== printer.id
      : known && printer.known && !printer.names.some(name => names.has(name))
    if (!names.size || different) {
      names.clear()
      id = undefined
      known = false
      clearTimeout(timer)
      deadline = Date.now() + WAIT_MS
      stopHidden.value = loading && !fromSetup && !previous?.setup
      if (stopHidden.value) timer = setTimeout(showStop, WAIT_MS)
    }
    printer.names.forEach(name => names.add(name))
    id ||= printer.id
    known ||= printer.known
    if (!loading || previous?.setup) showStop()
    fromSetup = false
    checkTime()
  }, { immediate: true })

  document.addEventListener('visibilitychange', checkTime)
  onScopeDispose(() => {
    document.removeEventListener('visibilitychange', checkTime)
    clearTimeout(timer)
    showStop()
  })
}
