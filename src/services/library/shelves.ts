/**
 * The Library's shelves and feed (Library v2, 5 Nov 2026): what MuonLibrary
 * draws, from the model service's public routes (src/public_v2.rs). All of
 * it is public: no account, no assertion.
 *
 * - Popular this week: `GET /v1/public/publications?sort=trending` (makes,
 *   prints, saves and downloads over 7 days, decayed);
 * - Made for M1: publications tagged `m1-ready`, else the catalogue's
 *   M1-tested prints from `GET /v1/public/discover`;
 * - From the community: the newest publications, a remix said as one.
 *
 * A publication is printed from its card through its G-code, if it has one
 * (publicationPrint), with the size and SHA-256 its publication lists.
 */
import { MODELS_URL, isAvailable, type CommunitySave, type PublicPublication, type ItemSetup } from './api'
import { LIBRARY_URL, loadDiscover, safePicture, type DiscoverCatalogue } from './discover'
import type { StoredFileFacts } from './print-on'

export interface ShelfCard {
  /** 'pub:<id>' or 'cat:<slug>': unique across shelves and kinds. */
  key: string;
  kind: 'publication' | 'catalogue';
  /** The publication's id, or the catalogue item's slug. */
  id: string;
  slug: string;
  title: string;
  picture: string | null;
  creator: string;
  handle: string | null;
  makes: number;
  remixes: number;
  /** How many people saved it (the heart); 0 from a service that doesn't say. */
  saves: number;
  /** The publication's category (home, workshop, tools, …), for the category chips. */
  category?: string | null;
  /** Every colour its pictures show it in (#rrggbb), first is the card's. */
  colours?: string[];
  /** The filament it was sliced for ("PLA") and its colour (#hex), when a source says: the glass badge (v3 L1). */
  material?: string | null;
  colour?: string | null;
  /** "2 h 5 min · 98 g · PLA", when known. */
  facts: string;
  size?: number[] | null;
  /** Made for M1: tagged m1-ready, or a catalogue print Muon3D tested on one. */
  m1: boolean;
  tags: string[];
  remixOf: { id: string, slug: string, title: string } | null;
  /** A make: the public print it was made from (model service KAN-1594). */
  makeOf: { id: string, slug: string, title: string } | null;
  createdAt: string | null;
  /** Its page on library.muon3d.com. */
  href: string;
}

/** A publication summary as `GET /v1/public/publications` answers it. */
export interface PublicationSummary {
  id: string;
  slug: string;
  title: string;
  category?: string;
  tags?: string[];
  creator: { handle: string | null, display_name: string | null };
  created_at: string;
  make_count?: number;
  remix_count?: number;
  save_count?: number;
  /** From publishing (#rrggbb) and the first G-code's setup; null on a service from before them. */
  colours?: string[];
  material?: string | null;
  size_mm?: number[] | null;
  print_profile?: { material?: string, estimated_seconds?: number, estimated?: boolean } | null;
  remix_of?: { id: string, slug: string, title: string } | null;
  make_of?: { id: string, slug: string, title: string } | null;
  thumbnail_url?: string | null;
}

export interface PublicationsPage {
  items: PublicationSummary[];
  next_cursor: string | null;
}

const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0

export function isSummary (item: unknown): item is PublicationSummary {
  const value = item as PublicationSummary | null
  return !!value && text(value.id) && text(value.slug) && text(value.title) &&
    typeof value.creator === 'object' && value.creator !== null
}

export function minutesText (seconds: number): string {
  const total = Math.max(1, Math.round(seconds / 60))
  if (total < 60) return `${total} min`
  return total % 60 ? `${Math.floor(total / 60)} h ${total % 60} min` : `${Math.floor(total / 60)} h`
}

export function creatorName (creator: PublicationSummary['creator']): string {
  return creator.display_name || (creator.handle ? `@${creator.handle}` : 'Muon3D maker')
}

export function summaryCard (item: PublicationSummary): ShelfCard {
  const tags = Array.isArray(item.tags) ? item.tags.filter(text) : []
  return {
    key: `pub:${item.id}`,
    kind: 'publication',
    id: item.id,
    slug: item.slug,
    title: item.title,
    picture: safePicture(item.thumbnail_url),
    creator: creatorName(item.creator),
    handle: item.creator.handle,
    makes: item.make_count ?? 0,
    remixes: item.remix_count ?? 0,
    saves: item.save_count ?? 0,
    category: text(item.category) ? item.category : null,
    colours: colourList(item.colours),
    material: text(item.material) ? item.material : text(item.print_profile?.material) ? item.print_profile!.material! : null,
    colour: colourList(item.colours)[0] ?? null,
    facts: item.print_profile?.estimated_seconds ? `${minutesText(item.print_profile.estimated_seconds)} estimated` : '',
    size: item.size_mm ?? null,
    m1: tags.includes('m1-ready'),
    tags,
    remixOf: item.remix_of ?? null,
    makeOf: item.make_of ?? null,
    createdAt: item.created_at ?? null,
    href: `${LIBRARY_URL}/p/${encodeURIComponent(item.slug)}`
  }
}

export function catalogueShelfCard (item: DiscoverCatalogue): ShelfCard {
  const facts = [
    item.print_time_s ? minutesText(item.print_time_s) : '',
    item.filament_g ? `${Math.round(item.filament_g)} g` : '',
    item.material ?? ''
  ].filter(Boolean).join(' · ')
  return {
    key: `cat:${item.slug}`,
    kind: 'catalogue',
    id: item.slug,
    slug: item.slug,
    title: item.title,
    picture: safePicture(item.thumbnail_url),
    creator: item.author,
    handle: null,
    makes: 0,
    remixes: 0,
    saves: 0,
    facts,
    m1: true,
    tags: [],
    remixOf: null,
    makeOf: null,
    createdAt: null,
    // A catalogue entry is not a publication: `/p/` would not find it.
    href: `${LIBRARY_URL}/search?q=${encodeURIComponent(item.title)}&sources=muon3d`
  }
}

/** Once each, in order. */
export function unique (cards: ShelfCard[]): ShelfCard[] {
  return cards.filter((card, index) => cards.findIndex(other => other.key === card.key) === index)
}

export async function loadPublications (
  query: { sort?: 'new' | 'popular' | 'trending', tag?: string, category?: string, cursor?: string | null, limit?: number },
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<PublicationsPage> {
  const params = new URLSearchParams()
  params.set('sort', query.sort ?? 'new')
  if (query.tag) params.set('tag', query.tag)
  if (query.category) params.set('category', query.category)
  if (query.cursor) params.set('cursor', query.cursor)
  params.set('limit', String(query.limit ?? 12))
  const response = await fetcher(`${MODELS_URL}/v1/public/publications?${params}`, { method: 'GET', credentials: 'omit', signal })
  if (!response.ok) throw new Error(response.status === 404 ? 'The Library isn\'t open yet.' : 'The Library didn\'t answer. Try again.')
  const body = await response.json().catch(() => null) as Partial<PublicationsPage> | null
  if (!body || !Array.isArray(body.items)) throw new Error('The Library sent an answer this version of Control can\'t read.')
  return { items: body.items.filter(isSummary), next_cursor: text(body.next_cursor) ? body.next_cursor : null }
}

export interface DiscoverShelves {
  popular: ShelfCard[];
  m1: ShelfCard[];
  catalogue?: { hero: { headline: string, card: ShelfCard } | null, shelves: Array<{ id: string, title: string, sub: string, cards: ShelfCard[] }>, week: ShelfCard[] };
  /** Why a shelf couldn't be read, when neither of its sources answered (v3: the shelf says so, the rest work). */
  errors: { popular?: string, m1?: string };
  /** No source could be reached at all: fetch itself failed (any browser's network error is a TypeError). */
  unreachable: boolean;
}

/** Whether a failed read never reached the service: fetch rejects with a TypeError, whatever the browser's wording. */
export function isNetworkError (error: unknown): boolean {
  return error instanceof TypeError
}

const reason = (result: PromiseSettledResult<unknown>): string =>
  result.status === 'rejected' ? (result.reason instanceof Error ? result.reason.message : String(result.reason)) : ''

/**
 * Popular this week and Made for M1, each from its own source with
 * Discover's shelf as the fallback. It never throws: a shelf neither source
 * answered for carries its reason in `errors`.
 */
export async function loadShelves (fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<DiscoverShelves> {
  const [discover] = await Promise.allSettled([loadDiscover(fetcher, signal)])
  const feed = discover.status === 'fulfilled' ? discover.value : null
  if (feed && Array.isArray(feed.shelves) && feed.new_this_week?.window_seconds === 604800 && Array.isArray(feed.made_for_m1?.items)) {
    const cards = (items: unknown[]) => unique(items.filter(isSummary).map(summaryCard))
    const hero = feed.hero?.target_kind === 'publication' && isSummary(feed.hero.target)
      ? { headline: feed.hero.headline, card: summaryCard(feed.hero.target) }
      : null
    return {
      popular: cards(feed.trending),
      m1: cards(feed.made_for_m1.items),
      errors: {},
      unreachable: false,
      catalogue: {
        hero,
        shelves: feed.shelves.filter(s => !!s && Array.isArray(s.items)).map(s => ({ id: `editorial-${s.slug}`, title: s.title, sub: s.description, cards: cards(s.items.filter(v => v.target_kind === 'publication').map(v => v.target)) })).filter(s => s.cards.length > 0),
        week: cards(Array.isArray(feed.new_this_week.items) ? feed.new_this_week.items : [])
      }
    }
  }
  const [trending, tagged] = await Promise.allSettled([
    loadPublications({ sort: 'trending', limit: 12 }, fetcher, signal),
    loadPublications({ sort: 'trending', tag: 'm1-ready', limit: 12 }, fetcher, signal)
  ])
  const errors: DiscoverShelves['errors'] = {}
  if (trending.status === 'rejected' && !feed) errors.popular = reason(trending)
  if (tagged.status === 'rejected' && !feed) errors.m1 = reason(tagged)
  const unreachable = [trending, tagged, discover].every(r => r.status === 'rejected' && isNetworkError(r.reason))
  const popular = trending.status === 'fulfilled' && trending.value.items.length
    ? trending.value.items.map(summaryCard)
    : (feed?.trending ?? []).filter(isSummary).map(summaryCard)
  const m1 = [
    ...(tagged.status === 'fulfilled' ? tagged.value.items.map(summaryCard).map(card => ({ ...card, m1: true })) : []),
    ...(feed?.m1_ready ?? []).filter(item => !!item && text(item.slug) && text(item.title)).map(catalogueShelfCard)
  ]
  return { popular: unique(popular), m1: unique(m1).slice(0, 12), errors, unreachable }
}

export interface FeedPost {
  key: string;
  card: ShelfCard;
  verb: 'made' | 'shared' | 'remixed';
}

export interface FeedPageOut {
  posts: FeedPost[];
  cursor: string | null;
}

/** The newest publications as posts: "Okoro shared Spiral vase", "Ines made Pocket robot". */
export async function loadFeedPage (cursor: string | null, fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<FeedPageOut> {
  const page = await loadPublications({ sort: 'new', cursor, limit: 12 }, fetcher, signal)
  return {
    posts: page.items.map(summaryCard).map(card => ({ key: card.key, card, verb: card.makeOf ? 'made' : card.remixOf ? 'remixed' : 'shared' })),
    cursor: page.next_cursor
  }
}

/** "12 min", "3 h", "yesterday", "4 Nov": how long ago, for a post. */
export function ago (iso: string | null, now = Date.now()): string {
  if (!iso) return ''
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return ''
  const minutes = Math.max(0, Math.round((now - then) / 60000))
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h`
  if (hours < 48) return 'yesterday'
  return new Date(then).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/** What Print on… needs for a public print: an item, its G-codes as setups, and the facts to check them against. */
export interface PublicationPrint {
  item: { id: string, name: string, version: number, setups: ItemSetup[], shared: { expected: Record<string, StoredFileFacts>, slug: string | null } };
}

/**
 * A publication as Print on… takes it, or null when it has no G-code with
 * a setup and a checksum (it is sliced first, on its page). Every G-code
 * is a setup, so Print on… picks the one that fits each printer; the bytes
 * are checked against that file's listed size and SHA-256 before anything
 * is sent (downloadSharedGcode).
 */
export function publicationPrint (publication: PublicPublication, id: string): PublicationPrint | null {
  const files = publication.files.filter(file => file.role === 'gcode' && !!file.setup && text(file.sha256))
  if (!files.length) return null
  return {
    item: {
      id,
      name: publication.title,
      version: publication.version,
      setups: files.map(file => ({ ...(file.setup as NonNullable<typeof file.setup>), file_id: file.id, print_seconds: file.print_seconds ?? null, filament_g: file.filament_g ?? null })),
      shared: {
        expected: Object.fromEntries(files.map(file => [file.id, { sha256: file.sha256, size_bytes: file.size_bytes, encoding: file.encoding }])),
        slug: publication.slug ?? null
      }
    }
  }
}

/** The facts line for a publication with a G-code. */
export function publicationFacts (publication: PublicPublication): string {
  const file = publication.files.find(f => f.role === 'gcode' && !!f.setup)
  if (!file?.setup) return ''
  return [
    file.print_seconds ? minutesText(file.print_seconds) : '',
    file.filament_g ? `${Math.round(file.filament_g)} g` : '',
    file.setup.material
  ].filter(Boolean).join(' · ')
}

/** One publication, as `GET /v1/public/publications/:id` answers it (no account needed). */
export async function loadPublication (id: string, fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<PublicPublication> {
  const response = await fetcher(`${MODELS_URL}/v1/public/publications/${encodeURIComponent(id)}`, { method: 'GET', credentials: 'omit', signal })
  if (!response.ok) throw Object.assign(new Error(response.status === 404 ? 'That print is no longer public.' : 'The Library didn\'t answer. Try again.'), { status: response.status })
  const body = await response.json().catch(() => null) as PublicPublication | null
  if (!body || typeof body.title !== 'string' || typeof body.version !== 'number' || !Array.isArray(body.files)) {
    throw new Error('The Library sent an answer this version of Control can\'t read.')
  }
  return body
}

/** The slug in a Library page's address, as written there when it can't be decoded. */
function slugOf (page: string): string {
  const raw = page.split('/p/')[1] ?? ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/** Only an https link: a save's own link comes from the service. */
function safeLink (value: string | null | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

/**
 * A save as a card (Yours: Saved, a collection). A saved public print is a
 * publication card that prints like any other; a saved catalogue or source
 * print opens where it lives. One no longer available is left out.
 */
export function saveCard (save: CommunitySave): ShelfCard | null {
  if (!save?.card || !text(save.card.title) || !isAvailable(save.card)) return null
  const target = save.target ?? { kind: '' }
  const id = text(target.id) ? target.id : text(target.external_id) ? target.external_id : null
  const publication = target.kind === 'publication' && !!id
  // A publication's page is the service's `/p/<slug>` on the Library site.
  const page = text(save.card.url) && /^\/p\/[^/?#]+$/.test(save.card.url) ? `${LIBRARY_URL}${save.card.url}` : null
  const href = publication ? page : safeLink(save.card.url)
  if (!href) return null
  return {
    key: `save:${save.id}`,
    kind: publication ? 'publication' : 'catalogue',
    id: id ?? save.id,
    slug: publication && page ? slugOf(page) : id ?? save.id,
    title: save.card.title,
    picture: safePicture(save.card.thumbnail_url),
    creator: save.card.creator ?? '',
    handle: null,
    makes: 0,
    remixes: 0,
    saves: 0,
    facts: '',
    m1: false,
    tags: [],
    remixOf: null,
    makeOf: null,
    createdAt: save.created_at || null,
    href
  }
}

/** A public print's first picture, from its page (a saved one's card has none). */
export async function publicationPicture (id: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  const publication = await loadPublication(id, fetcher)
  for (const image of publication.images ?? []) {
    const url = safePicture(image.url)
    if (url) return url
  }
  return null
}

/** Which list a See all page shows: a Discover shelf, or search results. */
export type GridSource = 'popular' | 'm1' | 'new' | 'search'

export interface GridPage {
  cards: ShelfCard[];
  cursor: string | null;
  /** Search answered by filtering the newest prints here: the service has no search yet. */
  local?: boolean;
}

/**
 * One page of a See all grid (Library v3 page 3/4). Popular, Made for M1
 * and New are the public lists; search is `GET /v1/public/search?q=`, and
 * on a service without it (404) the newest prints filtered here, so search
 * still works while that ships.
 */
export async function loadGrid (
  source: GridSource,
  options: { cursor?: string | null, query?: string } = {},
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<GridPage> {
  const cursor = options.cursor ?? null
  if (source === 'search') return searchPublications(options.query ?? '', cursor, fetcher, signal)
  const query = source === 'popular'
    ? { sort: 'popular' as const }
    : source === 'm1' ? { sort: 'trending' as const, tag: 'm1-ready' } : { sort: 'new' as const }
  const page = await loadPublications({ ...query, cursor, limit: 24 }, fetcher, signal)
  return {
    cards: page.items.map(summaryCard).map(card => source === 'm1' ? { ...card, m1: true } : card),
    cursor: page.next_cursor
  }
}

/** The words a card is found by: its title, maker and tags. */
export function cardMatches (card: ShelfCard, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const haystack = [card.title, card.creator, card.handle ?? '', ...card.tags].join(' ').toLowerCase()
  return words.every(word => haystack.includes(word))
}

/** As the service searches: the whole query within the title, the maker or a tag. */
export function searchMatches (card: ShelfCard, query: string): boolean {
  const q = query.trim().toLowerCase()
  return [card.title, card.creator, card.handle ?? '', ...card.tags].some(field => field.toLowerCase().includes(q))
}

async function searchPublications (query: string, cursor: string | null, fetcher: typeof fetch, signal?: AbortSignal): Promise<GridPage> {
  const q = query.trim()
  if (q.length < 2) throw new Error('Search for at least two letters.')
  if (q.length > 64) throw new Error('Search for at most 64 characters.')
  const params = new URLSearchParams({ q, limit: '24' })
  if (cursor) params.set('cursor', cursor)
  const response = await fetcher(`${MODELS_URL}/v1/public/search?${params}`, { method: 'GET', credentials: 'omit', signal })
  if (response.status === 404) {
    // An older model service: search the newest prints here instead.
    const newest = await loadPublications({ sort: 'new', limit: 48 }, fetcher, signal)
    return { cards: newest.items.map(summaryCard).filter(card => searchMatches(card, q)), cursor: null, local: true }
  }
  if (response.status === 429) throw new Error('Too many searches for a moment. Try again in a minute.')
  if (!response.ok) throw new Error('The Library didn\'t answer. Try again.')
  const body = await response.json().catch(() => null) as Partial<PublicationsPage> | null
  if (!body || !Array.isArray(body.items)) throw new Error('The Library sent an answer this version of Control can\'t read.')
  return { cards: body.items.filter(isSummary).map(summaryCard), cursor: text(body.next_cursor) ? body.next_cursor : null }
}

/** Only #rrggbb colours, lowercase, at most 8: the service's are, this keeps anything else out of a style. */
export function colourList (value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)).map(c => c.toLowerCase()).filter((c, i, all) => all.indexOf(c) === i).slice(0, 8)
}

/**
 * A print's makes or remixes (its page's shelves), newest first, as
 * `GET /v1/public/publications/:id/makes` (or `/remixes`) answers: `{items, next_cursor}`.
 */
export async function loadRelated (id: string, kind: 'makes' | 'remixes', fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<{ cards: ShelfCard[], more: boolean }> {
  const response = await fetcher(`${MODELS_URL}/v1/public/publications/${encodeURIComponent(id)}/${kind}?limit=12`, { method: 'GET', credentials: 'omit', signal })
  if (!response.ok) throw new Error('The Library didn\'t answer. Try again.')
  const body = await response.json().catch(() => null) as Partial<PublicationsPage> | null
  if (!body || !Array.isArray(body.items)) throw new Error('The Library sent an answer this version of Control can\'t read.')
  return { cards: body.items.filter(isSummary).map(summaryCard), more: text(body.next_cursor) }
}
