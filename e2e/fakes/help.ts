import type { Page, Request, Route } from '@playwright/test'

const PREFIX = '/v1/help'
const REQUEST_ID = 'hr_aaaaaaaaaaaaaaaa'
const start = Date.now()
const NOW = new Date(start).toISOString()
const VERIFIED_ON = new Date(start - 11 * 86_400_000).toISOString().slice(0, 10)
const due = new Date(start + 7 * 86_400_000)
const SESSION_ID = 'as_workshop'
const CLAIM_ID = 'W-7K2QD'
const CLUSTER_ID = 'wifi'
const POSTER = 'hm_workshop.webp'
const CACHE_PUBLIC = { 'Cache-Control': 'public, max-age=60' }

type Reply = NonNullable<Parameters<Route['fulfill']>[0]>
type HelpError = 'network' | {
  status: number;
  code: string;
  detail?: string;
  retryAfter?: number;
  extra?: Record<string, unknown>;
}

const printer = {
  printer_id: 'prn_workshop',
  name: 'Workshop M1',
  model: 'M1',
  serial: 'M1-0417',
  covered_until: new Date(start + 102 * 86_400_000).toISOString().slice(0, 10),
  in_warranty: true,
  open_claim_id: null as string | null
}

const articleSeeds = [
  {
    id: 'kb_home_wifi',
    number: 142,
    title: 'Put the printer on the same Wi-Fi',
    problem: 'Control can’t find your printer',
    path: '/help/printer/software/home-wifi',
    steps: [
      { n: 1, title: 'Put the printer and this device on the same Wi-Fi', body: 'Open Settings › Wi-Fi on the printer’s screen and compare the name.', media: null },
      { n: 2, title: 'Move closer to the router', body: 'Try again with a stronger Wi-Fi signal.', media: null },
      { n: 3, title: 'Check the network', body: 'Use the same home network on both devices.', media: null },
      { n: 4, title: 'Restart the printer', body: 'Open Control again after the printer is ready.', media: null }
    ]
  },
  {
    id: 'kb_wifi_drops',
    number: 187,
    title: 'Check the printer’s Wi-Fi signal',
    problem: 'Printer drops off Wi-Fi',
    path: '/help/printer/software/wifi',
    steps: [{ n: 1, title: 'Check Wi-Fi signal', body: 'Move the printer closer to the router.', media: null }]
  }
]

const articles = articleSeeds.map(({ id, number, title, problem, steps }) => ({
  id,
  number,
  title,
  problem,
  steps,
  hardware: ['control', 'm1'],
  versions: 'all',
  verified_on: VERIFIED_ON
}))

const links = articleSeeds.map(article => ({
  article_id: article.id,
  problem: article.problem,
  path: article.path
}))

const areas = [
  ['account', 'Account', 'Sign-in, passkeys, email, deleting your account', 'user'],
  ['printer', 'Printer', 'Hardware and software: Wi-Fi, filament, the screen', 'printer'],
  ['prints', 'Prints and quality', 'Stringing, warping, layers, prints that fail', 'box'],
  ['control', 'Control', 'Finding printers, the console and remote access', 'list'],
  ['app', 'App', 'Bluetooth, notifications and printing on your phone', 'phone'],
  ['library', 'Library', 'Saved prints, uploads and sharing', 'library'],
  ['warranty', 'Warranty', 'Cover for your printer and opening a claim', 'shield']
].map(([slug, label, blurb, icon]) => ({ slug, label, blurb, icon, root_node_id: `tn_${slug}` }))

function treeNode (id: string, parent_id: string | null, area: string, slug: string, label: string, fields = {}) {
  return {
    id,
    parent_id,
    area,
    slug,
    label,
    crumb: label,
    tree_label: label,
    hint: null,
    badge: null,
    question: null,
    question_crumb: null,
    article_id: null,
    action: null,
    sort: 0,
    ...fields
  }
}

const tree = {
  version: NOW,
  areas,
  nodes: [
    ...areas.map(area => treeNode(area.root_node_id, null, area.slug, area.slug, area.label, {
      question: area.slug === 'printer' ? 'Is it the hardware or the software?' : `What do you need help with in ${area.label}?`
    })),
    treeNode('tn_printer_software', 'tn_printer', 'printer', 'software', 'Software', {
      question: 'What is the printer doing?', question_crumb: 'What is it doing?', sort: 2
    }),
    treeNode('tn_printer_software_connection', 'tn_printer_software', 'printer', 'connection', 'Control or the app can’t find it', {
      crumb: 'Control can’t find it', tree_label: 'Connection', question: 'How are you trying to reach it?', question_crumb: 'How do you connect?'
    }),
    treeNode('tn_printer_software_connection_home_wifi', 'tn_printer_software_connection', 'printer', 'home-wifi', 'On my home Wi-Fi', {
      crumb: 'Home Wi-Fi', tree_label: 'Home Wi-Fi', article_id: articles[0].id
    }),
    treeNode('tn_printer_software_wifi', 'tn_printer_software', 'printer', 'wifi', 'It won’t connect to Wi-Fi', {
      crumb: 'Wi-Fi', tree_label: 'Wi-Fi', article_id: articles[1].id, sort: 1
    })
  ],
  most_read: links
}

const limits = {
  session: { used: 4, max: 10 },
  account: { used: 9, max: 30 },
  network: { used: 31, max: 200 }
}

const context = {
  articles_count: 48,
  trail_label: 'Printer › Software › Connection › Home Wi-Fi',
  trail_last_label: 'Home Wi-Fi',
  fixes_tried: 4,
  printer: { id: printer.printer_id, name: printer.name, model: printer.model, firmware: '3.1.4' },
  diagnostics: [
    { kind: 'report', id: 'R-4F2K', label: 'crash report R-4F2K' },
    { kind: 'log', label: 'log extract' }
  ],
  report_ids: ['R-4F2K'],
  codes: ['E-212']
}

const message = {
  id: 'am_workshop',
  role: 'assistant',
  text: 'Check that this device and the printer are using the same Wi-Fi.',
  citations: links.map((link, index) => ({ ...link, number: articles[index].number, verified_on: VERIFIED_ON })),
  matched: true,
  at: NOW
}

const claimSteps = (assessing: boolean) => [
  { key: 'received', at: NOW },
  { key: 'assessing', at: assessing ? NOW : null },
  { key: 'repair_or_replace', at: null, decision: null },
  { key: 'shipped', at: null, tracking_url: null }
]

const claim = {
  id: CLAIM_ID,
  state: 'assessing',
  printer: { name: printer.name, serial: printer.serial, covered_until: printer.covered_until },
  created_at: NOW,
  steps: claimSteps(true),
  waiting: null as { question: string, asked_at: string } | null,
  closed: null as { at: string, reason: string } | null
}

const adminClaim = {
  id: CLAIM_ID,
  person: { account_id: 'acc_workshop', name: 'Alex Morgan' },
  printer: { id: printer.printer_id, name: printer.name, serial_masked: 'M1-••17' },
  state: claim.state,
  waiting: false,
  sla: { due_at: due.toISOString(), state: 'ok', label: 'Due ' + due.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) },
  created_at: claim.created_at
}

const adminArticles = articles.map(article => ({
  ...article,
  state: 'published',
  affects_label: 'Control · M1 · all',
  verified_by_name: 'Jo Ellis',
  stale: false,
  used_30d: 12,
  updated_at: NOW,
  rev: 1
}))

/** Independent mutable fixtures and error switches for one browser test. */
export class HelpState {
  tree = structuredClone(tree)
  articles = structuredClone(articles)
  printers = [structuredClone(printer)]
  guestEmail = 'workshop@example.test'
  address: { name: string, line1: string, line2: string, city: string, postcode: string, country: string } | null = null
  limits = structuredClone(limits)
  context = structuredClone(context)
  transcript = [structuredClone(message)]
  resolved: boolean | null = null
  claim = structuredClone(claim)
  adminArticles = structuredClone(adminArticles)
  adminClaim = structuredClone(adminClaim)
  media: Record<string, { body: Buffer, contentType: string }> = {
    [POSTER]: {
      body: Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/vvEAAA=', 'base64'),
      contentType: 'image/webp'
    }
  }

  /** Exact method and path relative to /v1/help, such as GET /tree. */
  errors: Record<string, HelpError> = {}
  seen: string[] = []
}

function json (body: unknown, status = 200, headers: Record<string, string> = {}): Reply {
  return { status, json: body, headers }
}

function problem (error: Exclude<HelpError, 'network'>): Reply {
  const { status, code, detail = code, retryAfter, extra } = error
  return {
    status,
    contentType: 'application/problem+json',
    headers: retryAfter === undefined ? {} : { 'Retry-After': String(retryAfter) },
    body: JSON.stringify({
      ...extra,
      type: `https://muon3d.com/errors/${code}`,
      title: code,
      status,
      code,
      detail,
      request_id: REQUEST_ID,
      ...(retryAfter === undefined ? {} : { retry_after_s: retryAfter })
    })
  }
}

function expiresIn (durationMs: number) {
  return new Date(Date.now() + durationMs).toISOString()
}

function mediaReply ({ body, contentType }: HelpState['media'][string], range: string | undefined): Reply {
  const headers = {
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline',
    'Accept-Ranges': 'bytes'
  }
  if (!range) return { status: 200, body, contentType, headers }

  const match = /^bytes=(\d*)-(\d*)$/.exec(range)
  if (!match || (!match[1] && !match[2])) {
    return { status: 416, headers: { ...headers, 'Content-Range': `bytes */${body.length}` } }
  }
  const start = match[1] ? Number(match[1]) : Math.max(0, body.length - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), body.length - 1) : body.length - 1
  if (start > end) return { status: 416, headers: { ...headers, 'Content-Range': `bytes */${body.length}` } }

  return {
    status: 206,
    body: body.subarray(start, end + 1),
    contentType,
    headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${body.length}` }
  }
}

function list (items: unknown[]) {
  return { items, next_cursor: null, total_estimate: items.length }
}

function helpReply (state: HelpState, call: string, url: URL, request: Request): Reply {
  const path = url.pathname.slice(PREFIX.length)
  const noContent = { status: 204 }
  const audit = { audit_id: 'ha_workshop' }
  const claimPath = `/warranty-claims/${state.claim.id}`
  const adminClaimPath = `/admin/claims/${state.adminClaim.id}`
  switch (call) {
    case 'GET /tree': {
      const etag = `"${state.tree.version}"`
      const headers = { ...CACHE_PUBLIC, ETag: etag }
      return request.headers()['if-none-match'] === etag
        ? { status: 304, headers }
        : json(state.tree, 200, headers)
    }
    case 'GET /search': {
      const query = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      if (query.length < 2 || query.length > 100) return problem({ status: 400, code: 'bad_query', detail: 'q' })
      const items = state.tree.most_read
        .filter(item => item.problem.toLowerCase().includes(query))
        .map(item => ({ ...item, snippet: item.problem }))
      return json({ items })
    }
    case 'POST /outcomes':
      return noContent
    case 'POST /guest':
      state.guestEmail = request.postDataJSON().email
      return json({ request_id: 'gr_workshop', expires_at: expiresIn(10 * 60_000) }, 202)
    case 'POST /guest/verify':
      return json({ token: 'hg_playwright_fixture', expires_at: expiresIn(24 * 60 * 60_000), email: state.guestEmail })
    case 'POST /assistant/sessions':
      return json({
        session_id: SESSION_ID,
        context: state.context,
        limits: state.limits,
        pow: { challenge: '0'.repeat(64), difficulty: 18, expires_at: expiresIn(10 * 60_000) },
        auth: { kind: 'account', name: 'Alex Morgan' }
      }, 201)
    case 'POST /assistant/messages': {
      const { text } = request.postDataJSON()
      const turn = state.limits.session.used + 1
      const assistant = { ...message, id: `am_workshop_${turn}` }
      state.transcript.push(
        { id: `um_workshop_${turn}`, role: 'user', text: text.trim(), at: NOW, citations: [], matched: false },
        assistant
      )
      for (const limit of Object.values(state.limits)) limit.used += 1
      return json({ message: assistant, limits: state.limits, pow: null })
    }
    case `GET /assistant/sessions/${SESSION_ID}`:
      return json({
        session_id: SESSION_ID,
        context: state.context,
        limits: state.limits,
        transcript: state.transcript,
        resolved: state.resolved,
        ended: state.resolved !== null
      })
    case `POST /assistant/sessions/${SESSION_ID}/resolve`:
      state.resolved = request.postDataJSON().resolved
      return noContent
    case 'GET /warranty/printers':
      return json({ items: state.printers })
    case 'GET /warranty/address':
      return json({ address: state.address })
    case 'PUT /warranty/address':
      state.address = request.postDataJSON().address
      return noContent
    case 'GET /warranty-claims':
      return json({
        items: [{
          id: state.claim.id,
          state: state.claim.state,
          printer_name: state.claim.printer.name,
          created_at: state.claim.created_at,
          updated_at: NOW
        }]
      })
    case 'POST /warranty-claims': {
      const { printer_id, address } = request.postDataJSON()
      const ownedPrinter = state.printers.find(printer => printer.printer_id === printer_id)
      if (!ownedPrinter) return problem({ status: 403, code: 'not_owner' })
      if (ownedPrinter.open_claim_id) {
        return problem({ status: 409, code: 'claim_open', extra: { claim_id: ownedPrinter.open_claim_id } })
      }

      state.address = address
      state.claim = {
        ...state.claim,
        state: 'received',
        created_at: NOW,
        steps: claimSteps(false),
        waiting: null,
        closed: null
      }
      ownedPrinter.open_claim_id = state.claim.id
      state.adminClaim.state = state.claim.state
      return json({ id: state.claim.id, state: state.claim.state, created_at: state.claim.created_at, sla_due_at: state.adminClaim.sla.due_at }, 201)
    }
    case `GET ${claimPath}`:
      return json(state.claim)
    case `POST ${claimPath}/replies`:
      if (!state.claim.waiting || state.claim.state === 'shipped' || state.claim.state === 'closed') {
        return problem({ status: 409, code: 'bad_state', detail: `Claim ${state.claim.id} is ${state.claim.state}.` })
      }
      state.claim.waiting = null
      return noContent
    case 'GET /admin/summary':
      return json({
        knowledge: { articles: 48, unresolved_clusters: 7, retired: 5 },
        warranty: {
          open: 5,
          waiting: 2,
          closed: 38,
          over_sla: 1,
          over_sla_first: state.claim.id,
          median_decision_days: 1.6,
          decision_target_days: 3,
          replaced_ratio_30d: 0.18
        }
      })
    case 'GET /admin/articles':
      return json(list(state.adminArticles))
    case 'POST /admin/articles':
      return json({ id: 'kb_new', number: 188, rev: 1, ...audit }, 201)
    case 'POST /admin/media':
      return json({ id: 'hm_workshop', url: `${PREFIX}/media/${POSTER}`, poster_url: `${PREFIX}/media/${POSTER}`, ...audit }, 201)
    case 'GET /admin/unresolved':
      return json(list([{ cluster_key: CLUSTER_ID, title: 'Wi-Fi', chats: 1, last_at: NOW, session_ids: [SESSION_ID], drafted_article_id: null }]))
    case `GET /admin/transcripts/${SESSION_ID}`:
      return json({ session_id: SESSION_ID, started_at: NOW, trail_label: state.context.trail_label, transcript: state.transcript, diagnostics: state.context.diagnostics })
    case `POST /admin/unresolved/${CLUSTER_ID}/draft`:
      return json({ article_id: 'kb_draft', ...audit }, 201)
    case 'GET /admin/claims':
      return json(list([state.adminClaim]))
    case 'GET /admin/claims/export.csv':
      return {
        status: 200,
        contentType: 'text/csv',
        body: 'id,person,printer,serial_masked,state,sla_due_at,created_at,decided_at,shipped_at\n' +
          `${state.adminClaim.id},${state.adminClaim.person.name},${state.adminClaim.printer.name},${state.adminClaim.printer.serial_masked},${state.adminClaim.state},${state.adminClaim.sla.due_at},${state.adminClaim.created_at},,\n`
      }
    case `GET ${adminClaimPath}`:
      return json({
        ...state.adminClaim,
        person: { ...state.adminClaim.person, email: 'workshop@example.test' },
        printer: { ...state.adminClaim.printer, model: printer.model, serial: printer.serial, fleet_url: null },
        covered_until: printer.covered_until,
        description: 'The printer drops off Wi-Fi.',
        address: state.address,
        attachments: { trail: null, chat: null, log: null },
        events: [{ at: NOW, actor_label: 'the customer', kind: 'opened', text: null }]
      })
    case `POST ${adminClaimPath}/assess`:
      return json({ audit_id: null })
    case `POST ${adminClaimPath}/decision`:
      return json({ state: state.adminClaim.state, waiting: null, sla: state.adminClaim.sla, ...audit })
    case `POST ${adminClaimPath}/ship`:
      return json({ state: 'shipped', ...audit })
    case `POST ${adminClaimPath}/close`:
      return json({ state: 'closed', ...audit })
  }

  if (call.startsWith('GET /articles/')) {
    const id = path.slice('/articles/'.length)
    const article = state.articles.find(item => item.id === id || `KB-${String(item.number).padStart(4, '0')}` === id)
    if (article) return json(article, 200, CACHE_PUBLIC)
  }
  if (call.startsWith('GET /media/')) {
    const media = state.media[path.slice('/media/'.length)]
    if (media) return mediaReply(media, request.headers().range)
  }

  const adminArticle = /^\/admin\/articles\/([^/]+)(?:\/(verify|publish|retire|restore))?$/.exec(path)
  if (adminArticle) {
    const [, id, action] = adminArticle
    const article = state.adminArticles.find(item => item.id === id)
    if (article) {
      if (!action && request.method() === 'GET') {
        const leaves = state.tree.nodes.filter(node => node.article_id === id).map(node => ({ node_id: node.id, path: node.tree_label }))
        return json({ ...article, leaves })
      }
      if (!action && request.method() === 'PUT') {
        const { rev, ...changes } = request.postDataJSON()
        if (rev !== article.rev) return problem({ status: 409, code: 'edit_conflict', extra: { current: article } })
        Object.assign(article, changes)
        return json({ rev: ++article.rev, ...audit })
      }
      if (action && request.method() === 'POST') {
        if (action === 'verify') {
          article.verified_on = VERIFIED_ON
          return json({ verified_on: article.verified_on, verified_by_name: article.verified_by_name, rev: ++article.rev, ...audit })
        }
        article.state = action === 'retire' ? 'retired' : 'published'
        return json({ rev: ++article.rev, ...audit })
      }
    }
  }

  return problem({ status: 404, code: 'not_found' })
}

export async function serveHelp (page: Page, state: HelpState) {
  await page.route('**/v1/help/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const call = `${request.method()} ${url.pathname.slice(PREFIX.length)}`
    const origin = request.headers().origin
    const cors = {
      'Access-Control-Allow-Origin': origin ?? '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'authorization, content-type, if-none-match, muon-background, range',
      'Access-Control-Expose-Headers': 'etag, retry-after, x-request-id'
    }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })

    state.seen.push(call)
    const error = state.errors[call]
    if (error === 'network') return route.abort()
    const reply = error ? problem(error) : helpReply(state, call, url, request)
    await route.fulfill({ ...reply, headers: { ...cors, 'x-request-id': REQUEST_ID, ...reply.headers } })
  })
}
