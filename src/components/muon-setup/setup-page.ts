import type { DirectiveOptions } from 'vue'

// The router owns the page. A Bluetooth dialog may also cover a normal page.
const dialogs = new Set<HTMLElement>()
let route = false

function paint () {
  const active = route || dialogs.size > 0
  document.documentElement.classList.toggle('setup-open', active)
  window.muonSetupPaint?.(active)
}

export function setupRoute (name?: string | null) {
  document.documentElement.classList.remove('setup-loading')
  route = name === 'setup' || name === 'setup-find' || name === 'new-printer'
  paint()
}

function close (el: HTMLElement) {
  if (dialogs.delete(el)) paint()
}

function apply (el: HTMLElement, { value }: { value?: boolean }) {
  if (value === false) return close(el)
  if (dialogs.has(el)) return
  dialogs.add(el)
  paint()
}

export const setupPage: DirectiveOptions = { bind: apply, update: apply, unbind: close }
