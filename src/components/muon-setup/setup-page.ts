import type { DirectiveOptions } from 'vue'

// A Bluetooth dialog can open over another setup page and stay mounted when closed.
const pages = new Set<HTMLElement>()
let restore: (() => void) | undefined

function close (el: HTMLElement) {
  if (pages.delete(el) && !pages.size) {
    document.documentElement.classList.remove('setup-open')
    restore?.()
    restore = undefined
  }
}

function apply (el: HTMLElement, { value }: { value?: boolean }) {
  if (value === false) return close(el)
  if (pages.has(el)) return
  pages.add(el)
  if (pages.size > 1) return
  document.documentElement.classList.add('setup-open')
  // Take ownership of the first paint without flashing the normal tint between subscribers.
  if (window.muonEndSetupPaint && window.muonTheme?.tint) {
    restore = window.muonEndSetupPaint
    delete window.muonEndSetupPaint
    return
  }
  window.muonEndSetupPaint?.()
  const theme = window.muonTheme
  const tint = theme?.tint ?? document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!tint) return
  let previous = tint.content
  const paint = () => {
    previous = tint.content
    tint.content = '#07090a'
  }
  paint()
  const unsubscribe = theme?.subscribe(paint)
  restore = () => {
    unsubscribe?.()
    tint.content = previous
  }
}

export const setupPage: DirectiveOptions = { bind: apply, update: apply, unbind: close }
