/**
 * Client-side redaction for reports (E07 SPEC 5.1.3 and 1.7). Same rules and the same order as the console's
 * `redact` (muon-link-cloud `reports.rs`), so a line looks alike on both sides: the value after keys such as `password`,
 * `token`, `secret`, `key`, `psk`, `ssid`, `serial`, `credential` and `auth*`, the rest of an `Authorization`, `Cookie`
 * or `Set-Cookie` line, URL userinfo and the tokens in a non-web URL (`tgram://123:ABC/`), bearer and JWT-looking
 * words, IPv6 addresses, MAC addresses, a URL's query string, emails, printer serials `M1-XXXX-XXX` and IPv4 addresses.
 * Each match becomes `[redacted]`.
 */
import { SIGNATURE_WORDS } from './vocabulary'

export const REDACTED = '[redacted]'

// With a real `:` or `=` after it, the value of these is always redacted, whatever letters come before them
// (mqttpassword:, wifipassword=, adminpass:, dbpass=, privatekey:, secretkey=).
// A plural (`tokens`, `api_keys`) and a number after it (`token2=`) count too. `pass` alone: the letters before it
// (adminpass, dbpass) stay outside the match, which keeps the scan linear.
const STRONG_WORDS = String.raw`(?:password|passwd|passphrase|passcode|psk|token|secret|(?:api|private|secret|access)[_-]?key|pass|credentials?|cookie|session[_-]?id|bssid|serial(?:[ _-]?number)?|canbus[_-]?uuid|printer[_-]?id)s?(?:[_-]?\d+)?`
// These count only at a word start or after `_`/`-` (secret_key, x-api-key), so monkey, hotkey and author are left alone.
const WORD_START_WORDS = String.raw`(?:auth(?:orization|entication)?|ssid|sid|key|session|pwd|pw)s?(?:[_-]?\d+)?`
// The separator may follow escaped quotes (JSON inside a string: {\"password\":\"x\"}, any depth up to 16). A quoted value
// may hold escaped quotes, must close with as many backslashes as it opened with, and must be followed by the end of
// the line, a space or one of `,;})&]`; if not (`"ab"cd`) it is taken as unquoted. An unquoted value takes the rest of
// the line here; `keyedReplace` cuts it where a query string or a JSON object ends it.
const QUOTED = String.raw`(?<bs>\\{0,16})"(?:[^"\\\r\n]|\\.)*?\k<bs>"(?=\s|$|[,;})&\]])|(?<bq>\\{0,16})'(?:[^'\\\r\n]|\\.)*?\k<bq>'(?=\s|$|[,;})&\]])`
const KEY_VALUE = String.raw`(?<sep>\\{0,16}["']?\s*[=:]\s*)(?:(?<quoted>${QUOTED})|(?<plain>[^\r\n]+))`
const KEYED = new RegExp(String.raw`(?<key>${STRONG_WORDS})${KEY_VALUE}`, 'gi')
const KEYED_START = new RegExp(String.raw`(?<![A-Za-z])(?<key>${WORD_START_WORDS})${KEY_VALUE}`, 'gi')
// Strong words already match any prefix and case. For the rest require a
// camel-case boundary so ordinary words such as monkey remain intact.
const KEYED_CAMEL = new RegExp(String.raw`(?<=[a-z])(?<key>(?:Key|KEY|Ssid|SSID|Sid|SID|Session|SESSION|Auth|AUTH|Authorization|AUTHORIZATION|Authentication|AUTHENTICATION|Pwd|PWD|Pw|PW)[sS]?(?:[_-]?\d+)?)${KEY_VALUE}`, 'g')
// `token abc123`: a space instead of `=` or `:`. Only here the value must look like a secret (see `looksSecret`).
const SPACED = /(?<![A-Za-z])(password|passwd|passphrase|secret|token|api[ _-]?key|key)(\s+)([^\s,;&}"'()[\]]+)/gi
// `wifi psk "my pass"`: a quoted value after a key word and a space is always a secret.
const SPACED_QUOTED = /(?<![A-Za-z])(password|passwd|passphrase|psk|secret|token|api[ _-]?key|key)(\s+)("[^"\r\n]*"|'[^'\r\n]*')/gi
// `SSID HomeNet`, `wifi-sec.psk hunter2secret`: the next word is a name or a secret, unless it is an ordinary word of
// Control's own vocabulary ("ssid missing").
const SPACED_NAME = /(?<![A-Za-z])(ssid|psk)(\s+)([^\s,;&}"'()[\]=:]+)/gi
// A PIN: the whole word `pin` or `pin_code` with 4 to 8 digits. A Klipper pin (`pin: PA3`, `step_pin: ^PC1`) is kept: it is config the faults need.
const PIN = /(?<![A-Za-z0-9_-])(pin(?:[_-]?code)?)(\s*[=:]\s*)\d{4,8}(?![\w.])/gi
// `wpa_passphrase <ssid> <passphrase>`: both words.
const WPA_PASSPHRASE = /\b(wpa_passphrase)(\s+)("[^"\r\n]*"|'[^'\r\n]*'|\S+)(\s+)("[^"\r\n]*"|'[^'\r\n]*'|\S+)/gi
// `curl -u user:pass`, `curl --user user:pass`.
const CURL_USER = /(\s)(-u|--user)([\s=]+)("[^"\r\n]*"|'[^'\r\n]*'|\S+)/g
const HEADER = /\b((?:proxy-)?authorization|set-cookie|cookie)(\s*[=:]\s*)[^\r\n]+/gi
// Every quantifier that can run along a long line is bounded, so no rule is quadratic on a hostile line.
const USERINFO_PASSWORD = /\b([a-z][a-z0-9+.-]{0,31}:\/\/)[^\s/?#@:]{0,256}:[^\s@]{0,512}@/gi
const USERINFO = /\b([a-z][a-z0-9+.-]{0,31}:\/\/)[^\s/?#@]{0,256}@/gi
const APP_URL = /\b(?!(?:https?|wss?|file):)([a-z][a-z0-9+.-]{0,31}:\/\/)[^\s]+/gi
const WEB_URL = /\bhttps?:\/\/[^\s"'<>)]+/gi
const MAC = /\b[0-9a-f]{2}(?:[:-][0-9a-f]{2}){5}\b/gi
// Moonraker's access log: `200 GET /server/info (1.2.3.4) [user]`. The user in brackets at the end goes.
const ACCESS_USER = /(\(\s{0,8}[^)\s]{1,64}\)\s{1,8})\[(?!redacted\])[^\]\r\n]{1,256}\](?=\s|$)/g
const HEX_KEY = /\b[0-9a-f]{32,}\b/gi
const LONG_KEY = /[A-Za-z0-9+/_-]{40,}={0,2}/g
// OpenAI-style and Slack tokens.
const VENDOR_TOKEN = /\b(?:sk-[A-Za-z0-9_-]{16,}|xox[bpoa]-[A-Za-z0-9-]{10,})/g
const BRACKET_IPV6 = /\[([0-9a-fA-F:]+(?:%\w+)?)\](?::\d+)?/g
const EMAIL = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){1,8}/g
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

type Kind = 'quoted' | 'array' | 'plain'

/** The value of a key replaced by `[redacted]`: a quoted one keeps its quotes, an array and a plain value are replaced whole. */
function keyedValue (key: string, sep: string, value: string, kind: Kind = 'plain'): string {
  if (kind === 'quoted') {
    const open = /^\\*["']/.exec(value)?.[0] ?? ''
    const close = value.length > open.length ? (/\\*["']$/.exec(value.slice(open.length))?.[0] ?? '') : ''
    const body = value.slice(open.length, value.length - close.length)
    if (body.trim() === '' || body === REDACTED) return `${key}${sep}${value}`
    return `${key}${sep}${open}${REDACTED}${close}`
  }
  if (value.trim() === '' || value === REDACTED) return `${key}${sep}${value}`
  return `${key}${sep}${REDACTED}`
}

/** Where an unquoted value ends: a query value at `&` or a space, a JSON object at `,` or `}`, a plain line at the next `key=`. */
function valueEnd (value: string, before: string): number {
  const stop = (before === '?' || before === '&') ? /[&\s]/ : (before === '{' || before === '"' || before === "'") ? /[,}]/ : null
  const m = stop ? stop.exec(value) : /\s{1,64}[A-Za-z_][\w.-]*=(?!=)/.exec(value)
  return m ? m.index : value.length
}

/** The index just after the `]` that matches the `[` at the start of `value`, or -1 when the line ends first. Strings are skipped. */
function arrayEnd (value: string): number {
  let depth = 0
  let quote = ''
  for (let i = 0; i < value.length; i++) {
    const c = value[i]
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '[') depth++
    else if (c === ']' && --depth === 0) return i + 1
  }
  return -1
}

/** A plural key (`tokens`, `api_keys`, `credentials`), not `pass`. */
const isPlural = (key: string): boolean => /[^s]s(?:[_-]?\d+)?$/i.test(key) && !/pass$/i.test(key)

type Handler = (key: string, sep: string, value: string, before: string, kind: Kind) => string

/**
 * Replaces every `key<sep>value` that `regex` finds. The regex takes an unquoted value to the end of the line; this cuts
 * it where its context ends it (see `valueEnd`) and goes on from there, so a second key after it is seen too. A plural
 * key whose value starts with `[` is cut at the matching `]` (nested arrays too), or at the end of the line if it is
 * not closed there.
 */
function keyedReplace (line: string, regex: RegExp, handle: Handler): string {
  regex.lastIndex = 0
  let out = ''
  let at = 0
  for (let m = regex.exec(line); m; m = regex.exec(line)) {
    const { key, sep, quoted, plain } = m.groups as { key: string, sep: string, quoted?: string, plain?: string }
    const whole = m[0]
    const before = m.index > 0 ? line[m.index - 1] : ''
    let kind: Kind = 'plain'
    let value = plain ?? ''
    let end: number
    if (quoted !== undefined) {
      kind = 'quoted'
      value = quoted
      end = value.length
    } else if (value[0] === '[' && isPlural(key)) {
      kind = 'array'
      const close = arrayEnd(value)
      end = close < 0 ? value.length : close
    } else {
      end = valueEnd(value, before)
    }
    out += line.slice(at, m.index) + handle(key, sep, value.slice(0, end), before, kind)
    at = m.index + whole.length - (value.length - end)
    regex.lastIndex = at
  }
  return out + line.slice(at)
}

/**
 * Whether a value reads as a plain sentence: 3 or more space-separated words, each a number or a word of Control's own
 * vocabulary, at least one of them not a number ("Pass: 3 of 5 tests"). A row of numbers never is.
 */
export function readsAsSentence (value: string): boolean {
  const words = value.trim().split(/\s+/).filter(Boolean)
  let vocabulary = 0
  const plain = words.length >= 3 && words.every(w => {
    const core = w.replace(/['’]/g, '').replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '')
    if (/^\d+$/.test(core)) return true
    if (!SIGNATURE_WORDS.has(core.toLowerCase())) return false
    vocabulary++
    return true
  })
  return plain && vocabulary > 0
}

/** The sentence exception is for the whole word key, pass or session only: no prefix, nothing like secret_ or x- before it. */
function keyedOrSentence (key: string, sep: string, value: string, before: string, kind: Kind): string {
  if (kind === 'plain' && /^(?:key|pass|session)$/i.test(key) && !/[A-Za-z0-9_-]/.test(before) && readsAsSentence(value)) return `${key}${sep}${value}`
  return keyedValue(key, sep, value, kind)
}

function redactKeyed (line: string): string {
  line = line.replace(HEADER, (whole, key: string, sep: string) => whole.endsWith(REDACTED) ? whole : `${key}${sep}${REDACTED}`)
  if (line.includes('://')) line = line.replace(USERINFO_PASSWORD, `$1${REDACTED}@`).replace(USERINFO, `$1${REDACTED}@`).replace(APP_URL, `$1${REDACTED}`)
  if (/\bcurl\b/i.test(line)) line = line.replace(CURL_USER, (_whole, lead: string, flag: string, gap: string) => `${lead}${flag}${gap}${REDACTED}`)
  line = line.replace(WPA_PASSPHRASE, (_whole, cmd: string, g1: string, _a: string, g2: string) => `${cmd}${g1}${REDACTED}${g2}${REDACTED}`)
  line = line.replace(PIN, (_whole, key: string, sep: string) => `${key}${sep}${REDACTED}`)
  line = keyedReplace(line, KEYED, keyedOrSentence)
  line = keyedReplace(line, KEYED_START, keyedOrSentence)
  line = keyedReplace(line, KEYED_CAMEL, (key, sep, value, _before, kind) => keyedValue(key, sep, value, kind))
  line = line.replace(SPACED_QUOTED, (_whole, key: string, gap: string) => `${key}${gap}${REDACTED}`)
  line = line.replace(SPACED_NAME, (whole, key: string, gap: string, value: string) =>
    value === REDACTED || SIGNATURE_WORDS.has(value.toLowerCase()) ? whole : `${key}${gap}${REDACTED}`)
  return line.replace(SPACED, (whole, key: string, gap: string, value: string) =>
    value === REDACTED || !looksSecret(value) ? whole : `${key}${gap}${REDACTED}`)
}

/**
 * Cuts a long line to `max` characters for redaction, and drops the partial word at the cut (back to the last
 * whitespace), so half a secret is not left for a rule that needs the whole word.
 */
export function cutAtWord (text: string, max: number): string {
  if (text.length <= max) return text
  const head = text.slice(0, max)
  if (/\s/.test(text[max])) return head
  const space = head.search(/\s\S*$/)
  return space > 0 ? head.slice(0, space) : head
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
  return line.replace(VENDOR_TOKEN, REDACTED).replace(HEX_KEY, REDACTED).replace(LONG_KEY, (run) => /\d/.test(run) || (/[a-z]/.test(run) && /[A-Z]/.test(run)) ? REDACTED : run)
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
  let out = line.replace(ACCESS_USER, `$1${REDACTED}`)
  out = redactKeyed(out)
  out = redactUrlPaths(out)
  out = out.replace(BRACKET_IPV6, (whole, addr: string) => looksLikeIpv6(addr) ? REDACTED : whole)
  out = out.replace(MAC, REDACTED)
  out = redactTokens(out)
  out = redactUnlabelled(out)
  if (out.includes('@')) out = out.replace(EMAIL, REDACTED)
  out = out.replace(SERIAL, REDACTED)
  return redactIpv4(out)
}
