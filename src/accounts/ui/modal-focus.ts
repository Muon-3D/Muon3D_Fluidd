/** Keep keyboard navigation inside the top dialog, including a sheet’s footer. */
export function wrapTab (event: KeyboardEvent) {
  const panel = event.currentTarget as HTMLElement
  const items = Array.from(panel.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href], [tabindex]'))
    .filter(el => el.tabIndex >= 0 && !el.matches(':disabled, [type=hidden]') && !el.closest('[hidden]'))
  const first = items[0] ?? panel
  const last = items[items.length - 1] ?? panel
  if (event.target === panel || event.target === (event.shiftKey ? first : last)) {
    event.preventDefault()
    ;(event.shiftKey ? last : first).focus()
  }
}
