/** Menus and pickers own their open state, even when their content is attached elsewhere. */
export function closeBeforeQuestion (close: () => void) {
  window.addEventListener('system-question-opening', close)
  return () => window.removeEventListener('system-question-opening', close)
}
