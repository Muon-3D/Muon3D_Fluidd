import { printerPagesState, resolveSlug } from '@/services/printer-pages'

const addressKey = (apiUrl: string) => apiUrl.replace(/\/+$/, '').toLowerCase()

/**
 * Every name a loading screen has for the printer it waits for (KAN-15082): the page's slug, every alias of it, the
 * printer it resolves to (slug, id, address) and the address given. The opening page and the connecting screen use this
 * one function, so the same printer has a name in common on both, also a saved one without an id opened by an alias,
 * and the loading page's clock goes on across the handover.
 */
export function printerNames (slug: string | null | undefined, apiUrl?: string | null, ...more: Array<string | null | undefined>): string[] {
  const names = new Set<string>()
  const add = (name: string | null | undefined) => { if (name) names.add(name.toLowerCase()) }
  more.forEach(add)
  if (apiUrl) add(addressKey(apiUrl))
  const aliases: Record<string, string> = printerPagesState.aliases ?? {}
  const slugs = [slug, slug ? aliases[slug] : null]
  for (const one of slugs) {
    if (!one) continue
    add(one)
    const target = resolveSlug(one)
    if (!target) continue
    add(target.slug)
    if (target.kind === 'cloud') add(target.printerId)
    else if (target.kind === 'foreign') add(target.id)
    else {
      add(target.instance.endpointId)
      add(addressKey(target.instance.apiUrl ?? ''))
    }
  }
  // An alias names the same printer as the slug it stands for, both ways.
  for (const [alias, real] of Object.entries(aliases)) {
    if (names.has(alias.toLowerCase()) || names.has(real.toLowerCase())) {
      add(alias)
      add(real)
    }
  }
  return [...names]
}
