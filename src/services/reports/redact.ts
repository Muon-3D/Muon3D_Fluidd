/**
 * Client-side redaction for reports (E07 SPEC 5.1.3 and 1.7). Same rules and the same order as the console's
 * `redact` (muon-link-cloud `reports.rs`), so a line looks alike on both sides: the value after keys such as `password`,
 * `token`, `secret`, `key`, `psk`, `ssid`, `credential` and `auth*`, the rest of an `Authorization`, `Cookie` or
 * `Set-Cookie` line, URL userinfo and the tokens in a non-web URL (`tgram://123:ABC/`), bearer and JWT-looking
 * words, IPv6 addresses, a URL's query string, emails, printer serials `M1-XXXX-XXX` and IPv4 addresses. Each match
 * becomes `[redacted]`.
 */
export const REDACTED = '[redacted]'

const KEYED = /(\w*(?:password|passwd|pass(?:phrase)?|psk|token|secret|key|apikey|ssid|credentials?|auth\w*|cookie))(["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s&,;"'})]+)/gi
const HEADER = /\b((?:proxy-)?authorization|set-cookie|cookie)(\s*[=:]\s*)[^\r\n]+/gi
const USERINFO = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/?#@]*@/gi
const APP_URL = /\b(?!(?:https?|wss?|file):)([a-z][a-z0-9+.-]*:\/\/)[^\s]+/gi
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g
const SERIAL = /M1-[A-Z0-9]{4}-[A-Z0-9]{3}/g
const EDGE = /[()[\]"',;<>]/

function redactKeyed (line: string): string {
  line = line.replace(HEADER, (whole, key: string, sep: string) => whole.endsWith(REDACTED) ? whole : `${key}${sep}${REDACTED}`)
  line = line.replace(USERINFO, `$1${REDACTED}@`).replace(APP_URL, `$1${REDACTED}`)
  return line.replace(KEYED, (whole, key: string, sep: string, value: string) => {
    const quote = value[0] === '"' || value[0] === "'" ? value[0] : ''
    const body = quote ? value.slice(1, value.endsWith(quote) && value.length > 1 ? -1 : undefined) : value
    if (body === '' || body === REDACTED) return whole
    return `${key}${sep}${quote}${REDACTED}${quote && value.endsWith(quote) && value.length > 1 ? quote : ''}`
  })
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
      continue
    }
    const pre = word.slice(0, start)
    const post = word.slice(end)
    const hostPort = /^(.*):(\d+)$/.exec(core)
    const secret = bearer || isJwt(core) || looksLikeIpv6(core.replace(/\.+$/, '')) ||
      (!!hostPort && (looksLikeIpv6(hostPort[1]) || isIpv4(hostPort[1])))
    let next = core
    if (secret) next = REDACTED
    else if (core.includes('://') && core.includes('?')) next = `${core.slice(0, core.indexOf('?'))}?${REDACTED}`
    parts[i] = pre + next + post
    bearer = core.toLowerCase() === 'bearer'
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
  out = redactTokens(out)
  out = out.replace(EMAIL, REDACTED)
  out = out.replace(SERIAL, REDACTED)
  return redactIpv4(out)
}
