/**
 * Vuetify's table of icons, for the ones that come with a later page (more.ts). Apart from the plugin itself, so that a
 * component with such an icon does not bring all of Vuetify's set-up into whatever loads it.
 */
type IconSet = Record<string, unknown>

let table: IconSet | null = null
const early: IconSet[] = []

/** The plugin says where the icons live (plugins/vuetify.ts). */
export function useIconTable (values: IconSet): void {
  table = values
  Object.assign(table, ...early.splice(0))
}

export function addIcons (icons: IconSet): void {
  if (table) Object.assign(table, icons)
  else early.push(icons)
}
