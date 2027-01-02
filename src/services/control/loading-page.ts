import { nextTick, onScopeDispose, ref, watch, watchEffect } from 'vue'
import { nameOnPage, printerOnPage, printerPagesState, unsavedFor } from '@/services/printer-pages'
import { routedFromSetup, takeSetupPage } from '@/services/muon-setup/page-from-setup'

const WAIT_MS = 20_000
export const stopHidden = ref(false)

export function showStop () {
  stopHidden.value = false
}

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

function pressable (control: Element) {
  if (control.closest('.conn-screen__card, .printer-opening, .app-page-header, [hidden], [inert]') ||
    control.matches(':disabled, input[type=hidden], [aria-disabled=true]')) return false
  const style = getComputedStyle(control)
  if (style.visibility === 'hidden' || style.pointerEvents === 'none') return false
  for (let el: Element | null = control; el; el = el.parentElement) {
    if (getComputedStyle(el).display === 'none') return false
  }
  return true
}

interface Shell {
  $el: Element
  blankedForLanguage: boolean
  printerFrame: boolean
}

function watchQuestions (app: Shell) {
  watch(() => stopHidden.value && !app.blankedForLanguage && app.printerFrame, (hidden, _, cleanup) => {
    if (!hidden) return
    let cancelled = false
    let observer: MutationObserver | undefined
    cleanup(() => {
      cancelled = true
      observer?.disconnect()
    })

    // Inspect the new page after Vue removes the previous printer's controls.
    nextTick(() => {
      if (cancelled) return
      const root = app.$el
      const main = root.querySelector('.muon-main')
      if (!main) return
      const check = () => {
        // A dialog, or a menu the person opened; a hint that shows on pointing is neither.
        if (root.querySelector('.v-dialog__content--active, .menuable__content__active:not(.v-tooltip__content)') ||
          Array.from(main.querySelectorAll('button, a[href], input, [role=button]')).some(pressable)) showStop()
      }
      observer = new MutationObserver(check)
      const options = { childList: true, subtree: true }
      observer.observe(root, { ...options, attributeFilter: ['class'] })
      observer.observe(main, { ...options, attributeFilter: ['hidden', 'disabled', 'style', 'class', 'inert', 'href', 'role', 'type', 'aria-disabled'] })
      check()
    })
  }, { flush: 'sync' })
}

export function watchLoadingPage (app: Shell, page: () => { slug?: string, setup: boolean, loading: boolean }) {
  watchQuestions(app)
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
