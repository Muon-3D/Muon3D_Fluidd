import { readdirSync, readFileSync, statSync } from 'fs'
import path from 'path'
import type { Plugin } from 'postcss'

/**
 * Vuetify writes a class for every material colour in every shade, and for every margin and padding at every screen
 * width: half of the main stylesheet, of which the pages use a few (KAN-13770). A build keeps the ones whose name
 * stands somewhere in the source, ours or Vuetify's own components.
 *
 * Keep classes built at runtime by Vuetify's grid, table headers and rounded corners and Control's display switches.
 * The responsive typography, float and flex helpers below have literal names and a single Vuetify selector.
 */
const SPACING = /^[mp][axytrblse](?:-(?:sm|md|lg|xl))?-(?:n?\d+|auto)$/
const COLOURS = 'red|pink|purple|deep-purple|indigo|blue|light-blue|cyan|teal|green|light-green|lime|yellow|amber|orange|deep-orange|brown|blue-grey|grey'
const COLOUR = new RegExp(`^(?:${COLOURS})(?:--text)?$`)
const SHADE = /^(?:text--)?(?:lighten|darken|accent)-\d$/
const RESPONSIVE = /^(?:(?:flex|float)-(?:sm|md|lg|xl)-[a-z0-9-]+|text-(?:sm|md|lg|xl)-(?:h[1-6]|body-[12]|subtitle-[12]|button|caption|overline))$/

export const isUtility = (name: string): boolean => SPACING.test(name) || COLOUR.test(name) || SHADE.test(name)

/** Every word of the source that could be a class name. */
export function namesUsed (inputs: string[]): Set<string> {
  const names = new Set<string>()
  const scan = (file: string) => {
    for (const [name] of readFileSync(file, 'utf8').matchAll(/[a-z][a-z0-9-]*/g)) {
      if (isUtility(name) || RESPONSIVE.test(name)) names.add(name)
    }
  }
  const read = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__') read(at)
      } else if (/\.(?:vue|ts|js|scss|sass|css|html)$/.test(entry.name)) {
        scan(at)
      }
    }
  }
  for (const input of inputs) {
    if (statSync(input).isDirectory()) read(input)
    else scan(input)
  }
  return names
}

/** Whether a selector can match anything: it names no spacing or colour class the source doesn't. */
export const selectorUsed = (selector: string, used: Set<string>): boolean => {
  const helper = /^\.v-application \.([\w-]+)$/.exec(selector)?.[1]
  if (helper && RESPONSIVE.test(helper)) return used.has(helper)
  return [...selector.matchAll(/\.([a-zA-Z][\w-]*)/g)].every(([, name]) => !isUtility(name) || used.has(name))
}

export function onlyUsedUtilities (inputs = [path.resolve(__dirname, 'index.html'), path.resolve(__dirname, 'src'), path.resolve(__dirname, 'node_modules/vuetify/lib')]): Plugin {
  let used: Set<string> | null = null
  return {
    postcssPlugin: 'muon-only-used-utilities',
    OnceExit (root) {
      root.walkRules(/\.(?:[mp][axytrblse]-|(?:flex|float|text)-(?:sm|md|lg|xl)-|(?:deep|light|blue|red|pink|purple|indigo|cyan|teal|green|lime|yellow|amber|orange|brown|grey))/, rule => {
        used ??= namesUsed(inputs)
        const keep = rule.selectors.filter(selector => selectorUsed(selector, used!))
        if (keep.length === rule.selectors.length) return
        const parent = rule.parent
        if (keep.length) rule.selectors = keep
        else rule.remove()
        if (parent?.type === 'atrule' && !parent.nodes?.length) parent.remove()
      })
    }
  }
}
