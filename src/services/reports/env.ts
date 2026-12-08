/**
 * What a report says about this browser and build (E07 SPEC 5.1.4): browser, operating system, GPU, Control's
 * version and channel, and the printer's firmware. Small on purpose: the sheet lists every value it sends.
 */
import { updateWatch } from '@/services/updates/watch'
import { channelOf, type AuxUpdateStatus, type OtaChannel } from '@/services/updates/model'

export interface ClientEnv {
  browser: string;
  os: string;
  gpu?: string;
}

interface UaData {
  brands?: Array<{ brand: string, version: string }>;
  platform?: string;
  getHighEntropyValues?: (hints: string[]) => Promise<{ platformVersion?: string }>;
}

/** The Windows major version the browser reports (13 and up is Windows 11), learned once at start. */
let windowsPlatformMajor: number | null = null
let previewGpu: string | undefined

function uaData (): UaData | undefined {
  return (navigator as Navigator & { userAgentData?: UaData }).userAgentData
}

/** Asks the browser for the high-entropy platform version, which tells Windows 11 from 10. Best effort, once. */
export async function primeClientEnv (): Promise<void> {
  try {
    const high = await uaData()?.getHighEntropyValues?.(['platformVersion'])
    const major = Number.parseInt(high?.platformVersion ?? '', 10)
    if (Number.isFinite(major)) windowsPlatformMajor = major
  } catch { /* the user agent string alone then */ }
}

export function parseBrowser (ua: string, brands: UaData['brands'] = []): string {
  const brand = brands.find(b => /^(Microsoft Edge|Google Chrome)$/.test(b.brand))
  if (brand) return `${brand.brand === 'Microsoft Edge' ? 'Edge' : 'Chrome'} ${brand.version.split('.')[0]}`
  let m = /\bEdg(?:e|A|iOS)?\/(\d+)/.exec(ua)
  if (m) return `Edge ${m[1]}`
  m = /\b(?:Firefox|FxiOS)\/(\d+)/.exec(ua)
  if (m) return `Firefox ${m[1]}`
  m = /\b(?:Chrome|CriOS)\/(\d+)/.exec(ua)
  if (m) return `Chrome ${m[1]}`
  m = /\bVersion\/(\d+)[^ ]* (?:Mobile\/\S+ )?Safari/.exec(ua)
  if (m) return `Safari ${m[1]}`
  return 'Browser'
}

export function parseOs (ua: string, windowsMajor: number | null = null): string {
  let m = /Windows NT (\d+)/.exec(ua)
  if (m) return windowsMajor !== null && windowsMajor >= 13 ? 'Windows 11' : 'Windows 10'
  m = /(?:iPhone|iPad|iPod).*? OS (\d+)/.exec(ua)
  if (m) return `iOS ${m[1]}`
  m = /Android (\d+)/.exec(ua)
  if (m) return `Android ${m[1]}`
  m = /Mac OS X (\d+)[_.](\d+)/.exec(ua)
  if (m) return `macOS ${Number(m[1]) >= 11 ? m[1] : `${m[1]}.${m[2]}`}`
  if (/Linux|X11|CrOS/.test(ua)) return 'Linux'
  return 'Unknown OS'
}

/** The 3D preview hands over the context it already has; this never creates one. */
export function registerPreviewGl (gl: WebGLRenderingContext | WebGL2RenderingContext | null): void {
  previewGpu = undefined
  if (!gl) return
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const label = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ''
    if (label) previewGpu = label.slice(0, 64)
  } catch { /* no GPU line */ }
}

export function clientEnv (): ClientEnv {
  const ua = navigator.userAgent
  const env: ClientEnv = { browser: parseBrowser(ua, uaData()?.brands), os: parseOs(ua, windowsPlatformMajor) }
  if (previewGpu) env.gpu = previewGpu
  return env
}

/** `Chrome 131 · Windows 11`. */
export function platformString (env: ClientEnv = clientEnv()): string {
  return `${env.browser} · ${env.os}`
}

const viteEnv = () => import.meta.env as Record<string, string | undefined>

/** Control's version: `package.json`'s, plus `-rc1` and the like on a beta build only. */
export function controlVersion (): string {
  const env = viteEnv()
  const base = (env.VERSION || '0.0.0').replace(/^v/, '')
  return env.VITE_CONTROL_CHANNEL === 'beta' ? `${base}${env.VITE_CONTROL_VERSION_SUFFIX ?? ''}` : base
}

export type ReportChannel = OtaChannel

/** What decides the automatic-reports default: the connected printer's OTA channel and whether its image is an admin one. */
export interface ReportContext {
  channel?: ReportChannel;
  admin?: boolean;
}

/**
 * Admin or customer image, from the update status Control already keeps for the active printer (`/server/aux/update/status`,
 * `release.flavour`: 'consumer' or 'admin'; the hand-written status type does not name `release`, so it is read as raw
 * JSON). Nothing is fetched here: the status is the one `watchUpdates` polls. Unknown until the printer has answered.
 */
export function printerAdmin (): boolean | undefined {
  const flavour = (updateWatch.status as { release?: { flavour?: unknown } } | null)?.release?.flavour
  if (flavour === 'admin') return true
  if (flavour === 'consumer') return false
  return undefined
}

/** The printer's OTA channel, from the same update status: `channelOf` (KAN-9228). Unknown counts as stable. */
export function channelFromStatus (status: AuxUpdateStatus | null | undefined): ReportChannel | undefined {
  return channelOf(status) ?? undefined
}

export async function printerChannel (): Promise<ReportChannel | undefined> {
  return channelFromStatus(updateWatch.status)
}

let printerContext: () => ReportContext | null = () => ({ admin: printerAdmin(), channel: channelFromStatus(updateWatch.status) })

/** Replaces where the printer's channel and image come from (tests). */
export function setPrinterReportContext (read: () => ReportContext | null): void {
  printerContext = read
}

/** Dev and test overrides, used only while the printer's own value is unknown. */
function envContext (): ReportContext {
  const env = viteEnv()
  const channel = env.VITE_CONTROL_CHANNEL
  return {
    channel: channel === 'stable' || channel === 'beta' || channel === 'test' || channel === 'dev' ? channel : undefined,
    admin: env.VITE_CONTROL_ADMIN_BUILD === 'true' ? true : undefined
  }
}

/** The printer's value where known, else the env override, else stable (no printer connected counts as stable). */
export function reportContext (): ReportContext {
  let printer: ReportContext | null = null
  try { printer = printerContext() } catch { /* unknown */ }
  const env = envContext()
  return { channel: printer?.channel ?? env.channel, admin: printer?.admin ?? env.admin }
}

export function reportChannel (): ReportChannel {
  return reportContext().channel ?? 'stable'
}

export function isAdminBuild (): boolean {
  return reportContext().admin === true
}

/** The `channel` field of an API body: the console takes only stable and beta, so test and dev are sent as beta. */
export function controlChannel (): 'beta' | 'stable' {
  return reportChannel() === 'stable' ? 'stable' : 'beta'
}

/** The MuonOS version the active printer's Aux API reports, or null. */
export function printerFirmware (): string | null {
  return updateWatch.status?.current_version ?? null
}
