/**
 * Client-side redaction for reports (E07 SPEC 5.1.3 and 1.7). Same rules and the same order as the console's
 * `redact` (muon-link-cloud `reports.rs`), so a line looks alike on both sides: the value after keys such as `password`,
 * `token`, `secret`, `key`, `psk`, `ssid`, `credential` and `auth*`, the rest of an `Authorization`, `Cookie` or
 * `Set-Cookie` line, URL userinfo and the tokens in a non-web URL (`tgram://123:ABC/`), bearer and JWT-looking
 * words, IPv6 addresses, a URL's query string, emails, printer serials `M1-XXXX-XXX` and IPv4 addresses. Each match
 * becomes `[redacted]`.
 */
export const REDACTED = '[redacted]'

// A key word counts at a word start, or after `_` or `-` (secret_key, x-api-key, wifi_psk), or in camelCase (apiKey): not
// inside monkey, hotkey, bypass or author. The plain words key, pass and session are everyday English, so they are
// redacted only when what follows looks like a secret (see `looksSecret`); the rest always are.
const KEY_WORDS = String.raw`password|passwd|passphrase|psk|token|secret|api[_-]?key|ssid|credentials?|auth(?:orization|entication)?|cookie|session[_-]?id|sid|(?<=[_-])(?:key|pass)`
const WEAK_WORDS = String.raw`key|pass|session`
const KEY_VALUE = String.raw`(["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^,;&}\r\n]+)`
const KEYED = new RegExp(String.raw`(?<![A-Za-z])(${KEY_WORDS})${KEY_VALUE}`, 'gi')
const KEYED_WEAK = new RegExp(String.raw`(?<![A-Za-z_-])(${WEAK_WORDS})${KEY_VALUE}`, 'gi')
const KEYED_CAMEL = new RegExp(String.raw`(?<=[a-z])(Password|Passphrase|Psk|Token|Secret|ApiKey|Key|Ssid|Credentials?|SessionId)${KEY_VALUE}`, 'g')
// `token abc123`: a space instead of `=` or `:`. Only a value that looks like a secret is redacted.
const SPACED = /(?<![A-Za-z])(password|passwd|passphrase|secret|token|api[ _-]?key|key)(\s+)([^\s,;&}"'()[\]]+)/gi
const HEADER = /\b((?:proxy-)?authorization|set-cookie|cookie)(\s*[=:]\s*)[^\r\n]+/gi
const USERINFO_PASSWORD = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/?#@:]*:[^\s@]*@/gi
const USERINFO = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/?#@]*@/gi
const APP_URL = /\b(?!(?:https?|wss?|file):)([a-z][a-z0-9+.-]*:\/\/)[^\s]+/gi
const WEB_URL = /\bhttps?:\/\/[^\s"'<>)]+/gi
const HEX_KEY = /\b[0-9a-f]{32,}\b/gi
const LONG_KEY = /[A-Za-z0-9+/_-]{40,}={0,2}/g
const BRACKET_IPV6 = /\[([0-9a-fA-F:]+(?:%\w+)?)\](?::\d+)?/g
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g
const SERIAL = /M1-[A-Z0-9]{4}-[A-Z0-9]{3}/g
const EDGE = /[()[\]"',;<>]/

/** Whether one word looks like a secret: 16 or more characters, a digit among letters, a capital inside it, or a long number. */
export function looksSecret (word: string): boolean {
  const w = word.replace(/^["'`]+|["'`.,]+$/g, '')
  if (w.length >= 16) return true
  if (w.length < 6) return false
  if (/^\d+$/.test(w)) return true
  if (/\d/.test(w) && /[A-Za-z]/.test(w)) return true
  return /[a-z]/.test(w) && /[A-Z]/.test(w.slice(1))
}

function keyedValue (whole: string, key: string, sep: string, value: string): string {
  const quote = value[0] === '"' || value[0] === "'" ? value[0] : ''
  const closed = quote !== '' && value.length > 1 && value.endsWith(quote)
  const body = quote ? value.slice(1, closed ? -1 : undefined) : value
  if (body.trim() === '' || body === REDACTED) return whole
  return `${key}${sep}${quote}${REDACTED}${closed ? quote : ''}`
}

function redactKeyed (line: string): string {
  line = line.replace(HEADER, (whole, key: string, sep: string) => whole.endsWith(REDACTED) ? whole : `${key}${sep}${REDACTED}`)
  line = line.replace(USERINFO_PASSWORD, `$1${REDACTED}@`).replace(USERINFO, `$1${REDACTED}@`).replace(APP_URL, `$1${REDACTED}`)
  line = line.replace(KEYED, keyedValue).replace(KEYED_CAMEL, keyedValue)
  line = line.replace(KEYED_WEAK, (whole, key: string, sep: string, value: string) =>
    looksSecret(value.trim().split(/\s+/)[0]) ? keyedValue(whole, key, sep, value) : whole)
  return line.replace(SPACED, (whole, key: string, gap: string, value: string) =>
    value === REDACTED || !looksSecret(value) ? whole : `${key}${gap}${REDACTED}`)
}

/** A path segment that looks like an id or a secret: 20 or more characters with a digit or mixed case. */
function secretSegment (seg: string): boolean {
  return seg.length >= 20 && /^[\w.%~-]+$/.test(seg) && (/\d/.test(seg) || (/[a-z]/.test(seg) && /[A-Z]/.test(seg)))
}

/** Tokens that sit in the path of a web URL: Telegram bots, Discord and Slack webhooks, long id-like segments. */
function redactUrlPaths (line: string): string {
  return line.replace(WEB_URL, (url) => {
    const cut = url.search(/[?#]/)
    let path = cut < 0 ? url : url.slice(0, cut)
    const rest = cut < 0 ? '' : url.slice(cut)
    path = path
      .replace(/\/bot\d+:[\w-]+/gi, `/bot${REDACTED}`)
      .replace(/\/api\/webhooks\/\d+\/[\w-]+/gi, `/api/webhooks/${REDACTED}`)
      .replace(/(hooks\.slack\.com\/services\/)[^\s?#]+/gi, `$1${REDACTED}`)
    const m = /^([a-z]+:\/\/[^/]*)(.*)$/i.exec(path)
    if (m) path = m[1] + m[2].split('/').map(seg => secretSegment(seg) ? REDACTED : seg).join('/')
    return path + rest
  })
}

function redactUnlabelled (line: string): string {
  return line.replace(HEX_KEY, REDACTED).replace(LONG_KEY, (run) => /\d/.test(run) || (/[a-z]/.test(run) && /[A-Z]/.test(run)) ? REDACTED : run)
}

function isIpv4 (run: string): boolean {
  const parts = run.split('.')
  return parts.length === 4 && parts.every(p => /^\d{1,3}$/.test(p) && Number(p) <= 255)
}

function looksLikeIpv6 (token: string): boolean {
  const core = token.split('%')[0]
  return core.length >= 3 && core.includes(':') && /^[0-9a-fA-F:]+$/.test(core) &&
    (core.includes('::') || core.split(':').length - 1 === 7)
}

function isJwt (token: string): boolean {
  return token.startsWith('eyJ') && token.split('.').length === 3 && /^[A-Za-z0-9\-_.=]+$/.test(token)
}

function redactTokens (line: string): string {
  const parts = line.split(/(\s+)/)
  let bearer = false
  let basic = false
  for (let i = 0; i < parts.length; i += 2) {
    const word = parts[i]
    if (word === '') continue
    // Punctuation around a word is kept as it is, but the closing bracket of a `[redacted]` is part of the word.
    let start = 0
    let end = word.length
    while (start < end && EDGE.test(word[start]) && !word.startsWith(REDACTED, start)) start++
    while (end > start && EDGE.test(word[end - 1]) && !word.slice(start, end).endsWith(REDACTED)) end--
    const core = word.slice(start, end)
    if (core === '' || core === REDACTED) {
      bearer = false
      basic = false
      continue
    }
    const pre = word.slice(0, start)
    const post = word.slice(end)
    const hostPort = /^(.*):(\d+)$/.exec(core)
    const secret = bearer || (basic && /^[A-Za-z0-9+/=_-]{8,}$/.test(core)) || isJwt(core) || looksLikeIpv6(core.replace(/\.+$/, '')) ||
      (!!hostPort && (looksLikeIpv6(hostPort[1].replace(/^\[|\]$/g, '')) || isIpv4(hostPort[1])))
    let next = core
    if (secret) next = REDACTED
    else if (core.includes('://') && core.includes('?')) next = `${core.slice(0, core.indexOf('?'))}?${REDACTED}`
    parts[i] = pre + next + post
    bearer = core.toLowerCase() === 'bearer'
    basic = core.toLowerCase() === 'basic'
  }
  return parts.join('')
}

function redactIpv4 (line: string): string {
  return line.replace(/\d[\d.]*/g, (run, offset: number) => {
    const trimmed = run.replace(/\.+$/, '')
    const before = offset > 0 ? line[offset - 1] : ''
    if (/[A-Za-z0-9_]/.test(before) || !isIpv4(trimmed)) return run
    return REDACTED + run.slice(trimmed.length)
  })
}

/** One line (or any text) with what must not leave the browser replaced by `[redacted]`. */
export function redact (line: string): string {
  let out = redactKeyed(line)
  out = redactUrlPaths(out)
  out = out.replace(BRACKET_IPV6, (whole, addr: string) => looksLikeIpv6(addr) ? REDACTED : whole)
  out = redactTokens(out)
  out = redactUnlabelled(out)
  out = out.replace(EMAIL, REDACTED)
  out = out.replace(SERIAL, REDACTED)
  return redactIpv4(out)
}
