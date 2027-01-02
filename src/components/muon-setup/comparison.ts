import './comparison.css'
import SetupCharacters from './SetupCharacters.vue'

// Only the Bluetooth comparison needs the two rows or their sizing.
function fit (panel: HTMLElement, areas: HTMLElement[], rows: HTMLElement) {
  // Measure the space left for both rows without counting animated ink overflow.
  const last = areas[areas.length - 1]
  const room = () => {
    const bottom = last.offsetTop + last.offsetHeight + (parseFloat(getComputedStyle(panel).paddingBottom) || 0)
    return areas[0].clientHeight - rows.offsetTop - Math.max(0, bottom - panel.clientHeight)
  }
  for (const fit of ['room', 'compact', 'small', 'minimum']) {
    if (rows.offsetHeight <= room()) break
    panel.dataset.fit = fit
  }
  const available = room()
  if (available < rows.offsetHeight) panel.style.setProperty('--available-row', Math.max(38, Math.floor(available / 2)) + 'px')
}

export const comparison = { rows: SetupCharacters, fit }
