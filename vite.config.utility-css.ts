import { readdirSync, readFileSync } from 'fs'
import path from 'path'
import type { Plugin } from 'postcss'

/**
 * Vuetify writes a class for every material colour in every shade, and for every margin and padding at every screen
 * width: half of the main stylesheet, of which the pages use a few (KAN-13770). A build keeps the ones whose name
 * stands somewhere in the source, ours or Vuetify's own components.
 *
 * Only these two families are looked at, because only their names are always written out in full: `text-…`, `d-…`,
 * `rounded-…` and the like are put together at run time in places, so all of those stay. utility-css.spec.ts fails when
 * somebody starts putting a spacing or shade name together.
 */
const SPACING = /^[mp][axytrblse](?:-(?:sm|md|lg|xl))?-(?:n?\d+|auto)$/
const COLOURS = 'red|pink|purple|deep-purple|indigo|blue|light-blue|cyan|teal|green|light-green|lime|yellow|amber|orange|deep-orange|brown|blue-grey|grey'
const COLOUR = new RegExp(`^(?:${COLOURS})(?:--text)?$`)
const SHADE = /^(?:text--)?(?:lighten|darken|accent)-\d$/

export const isUtility = (name: string): boolean => SPACING.test(name) || COLOUR.test(name) || SHADE.test(name)

/** Every word of the source that could be a class name. */
export function namesUsed (dirs: string[]): Set<string> {
  const names = new Set<string>()
  const read = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__') read(at)
      } else if (/\.(?:vue|ts|js|scss|sass|css|html)$/.test(entry.name)) {
        for (const [name] of readFileSync(at, 'utf8').matchAll(/[a-z][a-z0-9-]*/g)) if (isUtility(name)) names.add(name)
      }
    }
  }
  dirs.forEach(read)
  return names
}

/** Whether a selector can match anything: it names no spacing or colour class the source doesn't. */
export const selectorUsed = (selector: string, used: Set<string>): boolean =>
  [...selector.matchAll(/\.([a-zA-Z][\w-]*)/g)].every(([, name]) => !isUtility(name) || used.has(name))

export function onlyUsedUtilities (dirs = [path.resolve(__dirname, 'src'), path.resolve(__dirname, 'node_modules/vuetify/lib')]): Plugin {
  let used: Set<string> | null = null
  return {
    postcssPlugin: 'muon-only-used-utilities',
    OnceExit (root) {
      root.walkRules(/\.(?:[mp][axytrblse]-|(?:deep|light|blue|red|pink|purple|indigo|cyan|teal|green|lime|yellow|amber|orange|brown|grey))/, rule => {
        used ??= namesUsed(dirs)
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
