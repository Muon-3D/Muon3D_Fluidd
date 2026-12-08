import Vue from 'vue'

export interface ToastItem {
  id: number
  kind: 'success' | 'info' | 'warning' | 'error'
  text: string
}

let nextToastId = 0

export const toastState = Vue.observable<{ items: ToastItem[] }>({
  items: []
})

export function dismissToast (id: number) {
  toastState.items = toastState.items.filter(t => t.id !== id)
}

export function showToast (opts: Omit<ToastItem, 'id'>) {
  const id = ++nextToastId
  toastState.items = [{ id, ...opts }, ...toastState.items].slice(0, 3)
  if (opts.kind === 'success' || opts.kind === 'info') {
    window.setTimeout(() => dismissToast(id), 4000)
  }
  return id
}
