<template>
  <div
    class="camera-page"
    :inert="full ? undefined : inert"
    :class="{ 'camera-page--phone': isMobileViewport, 'camera-page--full': full }"
    data-tid="camera-page"
    @keydown.esc="closeDetails"
  >
    <div
      v-if="camera"
      class="camera-grid"
    >
      <section
        class="camera-tile camera-tile--stream"
        data-tid="camera-tile"
      >
        <div
          v-if="cameras.length > 1 || isMobileViewport"
          ref="detailsBar"
          :inert="full ? '' : undefined"
          class="camera-tile__bar"
        >
          <nav
            v-if="cameras.length > 1"
            class="camera-chips"
            aria-label="Cameras"
            data-tid="camera-chips"
          >
            <router-link
              v-for="item in cameras"
              :key="item.uid"
              v-slot="{ href, navigate }"
              :to="cameraTo(item)"
              custom
            >
              <a
                :href="href"
                class="camera-chips__chip"
                :class="{ 'camera-chips__chip--on': item.uid === camera.uid }"
                :aria-current="item.uid === camera.uid ? 'page' : undefined"
                @click="navigate"
              >{{ item.name }}</a>
            </router-link>
          </nav>
          <template v-if="isMobileViewport">
            <button
              ref="detailsTrigger"
              type="button"
              class="camera-tile__more"
              aria-label="Stream info"
              data-tid="camera-details-trigger"
              :aria-expanded="detailsOpen ? 'true' : 'false'"
              aria-controls="camera-details"
              @click="toggleDetails"
            >
              <frame-icon name="more" />
            </button>
            <div
              v-show="detailsOpen"
              id="camera-details"
              ref="detailsPanel"
              class="camera-details camera-details--popover"
              tabindex="-1"
              aria-label="Stream information"
            >
              <b class="camera-details__name">{{ camera.name }}</b>
              <dl class="camera-kv">
                <div
                  v-for="row in detailRows"
                  :key="row.label"
                >
                  <dt>{{ row.label }}</dt><dd>{{ row.value }}</dd>
                </div>
              </dl>
              <router-link
                v-if="canManage"
                :to="settingsTo"
                class="cbtn cbtn--wide"
              >
                Camera settings
              </router-link>
            </div>
          </template>
        </div>

        <div
          ref="stage"
          class="camera-stage"
          :class="{ 'camera-stage--full': full }"
          data-tid="camera-stage"
          @error.capture="onStreamError"
        >
          <camera-item
            ref="item"
            :key="`${camera.uid}:${attempt}`"
            :camera="camera"
            :inert="streamError || stale ? '' : undefined"
            fullscreen
            class="camera-stage__item"
          />

          <div
            v-if="streamError"
            :inert="stale ? '' : undefined"
            class="camera-stage__error"
            role="alert"
            data-tid="camera-error"
          >
            <span class="camera-icon-square camera-icon-square--err">
              <frame-icon name="alert" />
            </span>
            <b>Can't reach {{ camera.name || 'this camera' }}</b>
            <span>The printer lists this camera, but its picture isn't coming through. Check it's plugged in, then try again.</span>
            <button
              type="button"
              class="cbtn"
              data-tid="camera-retry"
              @click="retry"
            >
              <frame-icon
                name="refresh"
                small
              />
              Retry
            </button>
          </div>

          <div
            v-else-if="!stale"
            class="camera-stage__live"
            data-tid="camera-live"
          >
            <span class="camera-stage__dot" />
            <strong>Live</strong>
            <span v-if="rateText">{{ rateText }}</span>
          </div>

          <div
            v-if="hasLights && !stale"
            class="camera-stage__side"
          >
            <button
              type="button"
              class="camera-stage__chip"
              :aria-pressed="lightsOn ? 'true' : 'false'"
              data-tid="camera-lights"
              @click="setLights(!lightsOn)"
            >
              <frame-icon
                name="bulb"
                small
              />
              {{ lightsOn ? 'Lights on' : 'Lights off' }}
            </button>
          </div>

          <no-way-line
            v-if="full"
            class="camera-stage__reach"
            :target="stopTarget"
            :name="stopName"
          />

          <div
            v-if="!streamError || full"
            class="camera-stage__glass"
          >
            <button
              v-if="!streamError && !stale"
              type="button"
              class="camera-stage__pill"
              data-tid="camera-stage-snapshot"
              @click="snapshot"
            >
              <frame-icon
                name="camera2"
                small
              />
              Snapshot
            </button>
            <button
              type="button"
              class="camera-stage__pill"
              data-tid="camera-stage-fullscreen"
              @click="fillScreen"
            >
              <frame-icon
                name="expand"
                small
              />
              {{ full ? 'Exit full screen' : 'Full screen' }}
            </button>
          </div>
        </div>
      </section>

      <aside
        v-if="!isMobileViewport"
        :inert="full ? '' : undefined"
        class="camera-tile camera-tile--info"
        data-tid="camera-info"
      >
        <header class="camera-tile__head">
          <frame-icon name="camera" />
          <b>{{ camera.name || 'Camera' }}</b>
        </header>
        <dl
          id="camera-details"
          class="camera-kv"
          aria-label="Stream information"
        >
          <div
            v-for="row in detailRows"
            :key="row.label"
          >
            <dt>{{ row.label }}</dt><dd>{{ row.value }}</dd>
          </div>
        </dl>
        <p
          v-if="hasLights && !lightsOn"
          class="camera-tile__note"
        >
          Lights off makes the picture dark
        </p>
        <router-link
          v-if="canManage"
          :to="settingsTo"
          class="cbtn cbtn--wide"
          data-tid="camera-settings"
        >
          Camera settings
        </router-link>
      </aside>
    </div>

    <div
      v-else
      class="camera-empty"
      data-tid="camera-empty"
    >
      <span class="camera-icon-square">
        <frame-icon name="camera" />
      </span>
      <b>This printer has no camera set up</b>
      <span v-if="locked">Only the printer's owner can add a camera.</span>
      <span v-else-if="!protectionKnown && !accessFailed">Checking who may add a camera…</span>
      <template v-else-if="!protectionKnown">
        <span>Couldn't check who may add a camera.</span>
        <button
          type="button"
          class="cbtn"
          data-tid="camera-empty-retry"
          @click="retryAccess"
        >
          Retry
        </button>
      </template>
      <template v-else>
        <span>Plug a camera in and add it here to watch your prints.</span>
        <router-link
          :to="addTo"
          class="cbtn cbtn--primary"
          data-tid="camera-add"
        >
          Add a camera
        </router-link>
      </template>
    </div>

    <v-dialog
      :value="manage !== null"
      max-width="880"
      scrollable
      :fullscreen="isMobileViewport"
      @input="$event || closeManage()"
    >
      <div
        ref="manageBox"
        class="camera-manage"
        :class="{ 'camera-manage--full': isMobileViewport }"
        data-tid="camera-manage"
      >
        <header class="camera-manage__head">
          <b id="camera-manage-title">Camera settings</b>
          <button
            type="button"
            class="cbtn cbtn--ghost"
            data-tid="camera-manage-close"
            @click="closeManage"
          >
            Done
          </button>
        </header>
        <p
          v-if="manage !== null && !protectionKnown && !accessFailed"
          role="status"
          class="camera-manage__wait"
        >
          Checking access…
        </p>
        <div
          v-else-if="manage !== null && !protectionKnown"
          role="alert"
          class="camera-manage__wait"
          data-tid="camera-access-failed"
        >
          Couldn't check access.
          <button
            type="button"
            class="cbtn cbtn--ghost"
            data-tid="camera-access-retry"
            @click="retryAccess"
          >
            Retry
          </button>
        </div>
        <protected-notice v-else-if="locked" />
        <camera-settings
          v-else-if="manage !== null"
          :key="manage"
          :start-add="manage === 'add'"
        />
      </div>
    </v-dialog>
  </div>
</template>

<script lang="ts">
import { Component, Mixins, Prop, Watch } from 'vue-property-decorator'
import type { RawLocation } from 'vue-router'
import BrowserMixin from '@/mixins/browser'
import OverviewMixin from '@/mixins/overview'
import CameraItem from '@/components/widgets/camera/CameraItem.vue'
import CameraSettings from '@/components/camera/manage/CameraSettings.vue'
import ProtectedNotice from '@/components/common/ProtectedNotice.vue'
import NoWayLine from '@/components/layout/NoWayLine.vue'
import { openPrinter, NO_NAME } from '@/services/control/emergency-stop'
import { jobTitle } from '@/services/jobs/model'
import { EventBus } from '@/eventBus'
import { settingsPrinter } from '@/services/settings/printer'
import { activeSlug } from '@/services/printer-pages'
import { scopedPath } from '@/router/printerPagePaths'
import { SocketActions } from '@/api/socketActions'
import { cameraAccessKnown, cameraAccessOf } from '@/router/printerSections'
import { cameraFor, liveFacts, snapshotName, snapshotPlan } from '@/services/camera/model'
import { cameraPage } from '@/services/camera/page-state'
import { cameraContext, resolveCameraUrl } from '@/services/camera/secure-url'
import type { WebcamConfig } from '@/store/webcams/types'

/**
 * Camera (`/boxwood-367a/camera/front`), v3: the picture full-bleed in a
 * 9-column tile, with Snapshot and Full screen (F) on it and one chip per
 * camera above it when there are several. Its stream info sits in a side
 * tile (on a phone, in the tile's ··· menu), without the credentials its
 * addresses may carry. What's printing is the header's second line.
 */
@Component({ components: { CameraItem, CameraSettings, ProtectedNotice, NoWayLine } })
export default class Camera extends Mixins(OverviewMixin, BrowserMixin) {
  @Prop(String) readonly inert?: string

  detailsOpen = false
  requesting = false

  get full () {
    return cameraPage.full
  }

  // In full screen the page still owns Exit. Apply the router's stale lock to
  // the picture and its controls separately so Exit stays in the tab order.
  get stale () {
    return this.full && this.inert !== undefined
  }

  /** The stream's picture failed to load; Retry draws it again. */
  streamError = false
  attempt = 0

  /** The last cameras this printer listed, for the stretch after its socket drops (the store is emptied then). */
  kept: { generation: number, cameras: WebcamConfig[] } = { generation: 0, cameras: [] }

  get printerGeneration () {
    return settingsPrinter(this.$store).generation
  }

  @Watch('printerGeneration')
  onPrinterSwitch () {
    this.leaveFullScreen()
    this.detailsOpen = false
    this.streamError = false
    if (!this.protectionKnown) this.watchAccess()
  }

  get liveCameras (): WebcamConfig[] {
    return (this.$store.getters['webcams/getEnabledWebcams'] as WebcamConfig[] | undefined) ?? []
  }

  get cameras (): WebcamConfig[] {
    // A dropped socket empties the list; the page keeps its last view, as the banner says, not "no camera".
    if (!this.liveCameras.length && !this.socketConnected && this.kept.generation === this.printerGeneration) return this.kept.cameras
    return this.liveCameras
  }

  @Watch('liveCameras', { immediate: true })
  onLiveCameras (live: WebcamConfig[]) {
    if (live.length) this.kept = { generation: this.printerGeneration, cameras: live }
  }

  get camera (): WebcamConfig | null {
    return cameraFor(this.cameras, this.$route.params.cameraId)
  }

  get facts (): string {
    return liveFacts({
      printing: this.printerPrinting,
      paused: this.printerPaused,
      name: this.jobFile ? jobTitle(this.jobFile) : '',
      progress: this.progress,
      layer: this.layer,
      layers: this.layers,
      left: this.leftText
    })
  }

  /** "Live view of Boxwood · M1 bracket · 44% · 49m left", under the title. */
  get headerLine (): string {
    if (!this.camera) return ''
    const facts = this.facts
    return `Live view of ${this.printerName}${facts ? ` · ${facts}` : ''}`
  }

  @Watch('headerLine', { immediate: true })
  onHeaderLine (line: string) {
    cameraPage.subtitle = line
  }

  @Watch('camera')
  onCameraChange () {
    if (!this.camera) this.leaveFullScreen()
    this.streamError = false
  }

  get detailRows (): Array<{ label: string, value: string }> {
    const camera = this.camera
    if (!camera) return []
    return [
      { label: 'Service', value: this.detail(camera.service) },
      { label: 'Stream', value: this.displayUrl(camera.stream_url) },
      { label: 'Snapshot', value: this.displayUrl(camera.snapshot_url) },
      { label: 'Frame rate', value: this.frameRate },
      { label: 'Turned', value: this.turnedText },
      ...(this.timelapseSupported ? [{ label: 'Timelapse', value: this.timelapseOn ? 'On' : 'Off' }] : [])
    ]
  }

  /** The rate the camera is set to stream at, beside Live. */
  get rateText (): string {
    const fps = this.camera?.target_fps
    return fps ? `${fps} fps` : ''
  }

  cameraTo (camera: WebcamConfig): string {
    return scopedPath(`/camera/${encodeURI(camera.uid)}`, activeSlug())
  }

  /** The camera settings open over this page (`?manage=1`), so the camera stays behind them. */
  get settingsTo (): RawLocation {
    return { path: this.cameraPagePath, query: { manage: '1' } }
  }

  /** The same, at the stream types. */
  get addTo (): RawLocation {
    return { path: this.cameraPagePath, query: { manage: 'add' } }
  }

  /** This page's own address, camera and all. */
  get cameraPagePath (): string {
    return this.$route?.path ?? scopedPath('/camera', activeSlug())
  }

  /** What the settings are open on: 'add' (the stream types), '1' (the list), or null when closed. */
  get manage (): string | null {
    const value = this.$route?.query?.manage
    return value === 'add' || value === '1' ? value : null
  }

  /** Protection on and this browser has no identity: the owner changes cameras, at the printer or signed in. */
  get locked (): boolean {
    return this.$store.getters['protection/isLocked'] as boolean
  }

  /**
   * Whether who may change cameras is known: server.info has loaded and either
   * the printer has no `muon_protection` or its status has arrived. It fails
   * closed: until then (or if the status was unreadable) nobody is offered Add a
   * camera or the settings, only a way to ask again.
   */
  get protectionKnown (): boolean {
    return cameraAccessKnown(cameraAccessOf(this.$store))
  }

  /** This browser may change cameras: not locked out, and who may is known. The Camera settings links show only then. */
  get canManage (): boolean {
    return this.protectionKnown && !this.locked
  }

  /** The status didn't arrive in time: say so, with Retry, rather than wait for ever. */
  accessFailed = false
  private accessTimer: number | null = null

  watchAccess () {
    if (this.accessTimer !== null) window.clearTimeout(this.accessTimer)
    this.accessFailed = false
    this.accessTimer = window.setTimeout(() => { this.accessFailed = !this.protectionKnown }, 3000)
  }

  retryAccess () {
    const access = cameraAccessOf(this.$store)
    // Before server.info has loaded, ask for that; protection's status only where the printer has the component.
    if (!access.loaded) SocketActions.serverInfo()
    else if (access.hasProtection) this.$store.dispatch('protection/init')
    this.watchAccess()
  }

  /** Unknown (on this page, or over its settings): start the clock for the error and Retry. */
  @Watch('protectionKnown', { immediate: true })
  onProtectionKnown (known: boolean) {
    if (known) this.accessFailed = false
    else this.watchAccess()
  }

  @Watch('manage', { immediate: true })
  onManage (manage: string | null) {
    if (manage !== null) this.labelDialog()
  }

  /** v-dialog puts its role on its own content element, which a label inside it can't reach: name it once it is drawn. */
  labelDialog () {
    this.$nextTick(() => {
      const box = this.$refs.manageBox as HTMLElement | undefined
      box?.closest('[role="dialog"]')?.setAttribute('aria-labelledby', 'camera-manage-title')
    })
  }

  closeManage () {
    this.$router.replace({ path: this.cameraPagePath, query: {} }).catch(() => {})
  }

  /** An image or video in the stage that couldn't load: the camera's address doesn't answer. */
  onStreamError (event: Event) {
    const target = event.target
    if (target instanceof HTMLImageElement || target instanceof HTMLVideoElement) this.streamError = true
  }

  retry () {
    this.streamError = false
    this.attempt++
  }

  get lightsOn (): boolean {
    return this.lightsValue > 0
  }

  get timelapseSupported (): boolean {
    return this.$store.getters['server/componentSupport']('timelapse') as boolean
  }

  get timelapseOn (): boolean {
    return !!this.$store.state.timelapse?.settings?.enabled
  }

  get turnedText (): string {
    const camera = this.camera
    if (!camera || (camera.rotation == null && camera.flip_horizontal == null && camera.flip_vertical == null)) return 'Unknown'
    const parts: string[] = []
    if (camera.rotation) parts.push(`${camera.rotation}°`)
    if (camera.flip_horizontal) parts.push('flipped across')
    if (camera.flip_vertical) parts.push('flipped up and down')
    return parts.join(', ') || 'Not turned'
  }

  get frameRate (): string {
    const camera = this.camera
    if (!camera || camera.target_fps == null) return 'Unknown'
    const idle = camera.target_fps_idle == null ? 'unknown' : camera.target_fps_idle
    return `${camera.target_fps} fps, ${idle} idle`
  }

  detail (value: unknown): string {
    if (value == null || String(value).trim() === '') return 'Unknown'
    return String(value)
  }

  displayUrl (value: string | undefined): string {
    return value ? redactCameraUrl(value) : 'Unknown'
  }

  toggleDetails () {
    if (this.detailsOpen) this.closeDetails()
    else {
      this.detailsOpen = true
      this.$nextTick(() => (this.$refs.detailsPanel as HTMLElement | undefined)?.focus())
    }
  }

  closeDetails () {
    if (!this.detailsOpen) return
    const panel = this.$refs.detailsPanel as HTMLElement | undefined
    const restoreFocus = !!panel?.contains(document.activeElement)
    this.detailsOpen = false
    if (restoreFocus) {
      this.$nextTick(() => (this.$refs.detailsTrigger as HTMLButtonElement | undefined)?.focus())
    }
  }

  mounted () {
    EventBus.bus.$on('camera-snapshot', this.snapshot)
    EventBus.bus.$on('camera-fullscreen', this.fillScreen)
    document.addEventListener('click', this.onDocumentClick)
    document.addEventListener('fullscreenchange', this.onFullscreenChange)
    window.addEventListener('popstate', this.leaveFullScreen)
    window.addEventListener('pagehide', this.leaveFullScreen)
    document.addEventListener('keydown', this.onKeydown)
  }

  beforeDestroy () {
    if (this.accessTimer !== null) window.clearTimeout(this.accessTimer)
    cameraPage.subtitle = ''
    EventBus.bus.$off('camera-snapshot', this.snapshot)
    EventBus.bus.$off('camera-fullscreen', this.fillScreen)
    document.removeEventListener('click', this.onDocumentClick)
    document.removeEventListener('fullscreenchange', this.onFullscreenChange)
    window.removeEventListener('popstate', this.leaveFullScreen)
    window.removeEventListener('pagehide', this.leaveFullScreen)
    document.removeEventListener('keydown', this.onKeydown)
    this.leaveFullScreen()
  }

  onDocumentClick (event: MouseEvent) {
    const bar = this.$refs.detailsBar as HTMLElement | undefined
    if (!this.detailsOpen || (event.target instanceof Node && bar?.contains(event.target))) return
    this.closeDetails()
  }

  stopTarget () {
    return openPrinter(this.$store)
  }

  get stopName () {
    const target = this.stopTarget()
    return target?.savedName ?? target?.name ?? NO_NAME
  }

  onKeydown (event: KeyboardEvent) {
    if (event.key === 'Escape' && !event.defaultPrevented) this.leaveFullScreen()
  }

  onFullscreenChange () {
    if (document.fullscreenElement !== document.documentElement) cameraPage.full = false
    else if (this.requesting) cameraPage.full = true
  }

  @Watch('$route.fullPath')
  leaveFullScreen () {
    this.requesting = false
    if (!this.full) return
    cameraPage.full = false
    if (document.fullscreenElement === document.documentElement) document.exitFullscreen().catch(() => {})
  }

  async fillScreen () {
    if (this.full) return this.leaveFullScreen()
    if (this.requesting || !this.$refs.stage || this.manage || document.fullscreenElement) return
    const root = document.documentElement
    this.requesting = true
    try {
      // Request the document to keep the original header and notice. Until
      // the browser accepts, leave the ordinary page completely usable.
      await root.requestFullscreen()
    } catch {
      if (this.requesting) EventBus.$emit('Full screen is unavailable in this browser.', { type: 'warning', timeout: 5000 })
      this.requesting = false
      return
    }
    if (!this.requesting) {
      // Escape or navigation won the race with the browser.
      if (document.fullscreenElement === root) document.exitFullscreen().catch(() => {})
      return
    }
    this.requesting = false
    cameraPage.full = document.fullscreenElement === root
  }

  /**
   * Saves the frame on screen as a JPEG. A camera on another address that
   * doesn't allow it can't be drawn; then its own snapshot address opens,
   * or the page says it can't.
   */
  async snapshot () {
    const { current } = settingsPrinter(this.$store)
    const camera = this.camera
    if (!camera) return
    const item = this.$refs.item as (CameraItem & { componentInstance?: { streamingElement?: Element } }) | undefined
    const element = item?.componentInstance?.streamingElement
    const name = snapshotName(this.printerName, camera.name ?? 'camera', new Date())
    try {
      const blob = await frameOf(element, { rotation: camera.rotation, flipX: camera.flip_horizontal, flipY: camera.flip_vertical })
      if (!current()) return
      if (blob) {
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = name
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
        return
      }
    } catch {
      // A frame from another address that doesn't allow it: fall through.
    }
    if (!current()) return
    if (camera.snapshot_url) {
      const snapshot = resolveCameraUrl(camera.snapshot_url, cameraContext(this.$store.state))
      if (snapshot.blocked) EventBus.$emit(snapshot.reason, { type: 'warning', timeout: 5000 })
      else window.open(snapshot.url.toString(), '_blank', 'noopener')
    } else {
      EventBus.$emit("This camera's picture can't be saved from here.", { type: 'warning', timeout: 5000 })
    }
  }
}

/** Camera addresses may embed basic-auth credentials or arbitrary signed query values. */
export function redactCameraUrl (value: string): string {
  try {
    const absolute = /^[a-z][a-z\d+.-]*:/i.test(value)
    const url = new URL(value, document.URL)
    url.username = ''
    url.password = ''
    const keys = Array.from(url.searchParams.keys())
    for (const key of keys) url.searchParams.set(key, '[redacted]')
    url.hash = ''
    const shown = absolute ? url.toString() : `${url.pathname}${url.search}`
    return shown.replace(/%5Bredacted%5D/g, '[redacted]')
  } catch {
    return 'Unknown'
  }
}

/** The frame an image or video shows now, turned as the page turns it, as a JPEG; null when it isn't one. */
function frameOf (element: Element | undefined, turn: Parameters<typeof snapshotPlan>[2]): Promise<Blob | null> {
  let width = 0
  let height = 0
  if (element instanceof HTMLImageElement) {
    width = element.naturalWidth
    height = element.naturalHeight
  } else if (element instanceof HTMLVideoElement) {
    width = element.videoWidth
    height = element.videoHeight
  }
  if (!element || !width || !height) return Promise.resolve(null)
  const plan = snapshotPlan(width, height, turn)
  const canvas = document.createElement('canvas')
  canvas.width = plan.width
  canvas.height = plan.height
  const context = canvas.getContext('2d')
  if (context) {
    for (const [op, a, b] of plan.steps) {
      if (op === 'translate') context.translate(a, b as number)
      else if (op === 'scale') context.scale(a, b as number)
      else context.rotate(a)
    }
    context.drawImage(element as HTMLImageElement | HTMLVideoElement, -width / 2, -height / 2, width, height)
  }
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(blob => resolve(blob), 'image/jpeg', 0.92)
    } catch (e) {
      reject(e)
    }
  })
}
</script>

<style lang="scss" scoped>
  .camera-manage--full {
    max-height: none !important;
    border-radius: 0 !important;
  }

  .camera-manage {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-height: calc(100vh - 48px);
    padding: 16px 20px;
    overflow-y: auto;
    border-radius: 24px;
    background: var(--m3d-surface-solid, var(--m3d-surface));
    color: var(--m3d-text);
  }

  .camera-manage__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 18px;
  }

  .camera-grid {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 16px;
    align-items: start;
  }

  .camera-tile {
    position: relative;
    border-radius: 22px;
    background: var(--m3d-surface);
  }

  .camera-tile--stream {
    grid-column: span 9;
    overflow: hidden;
  }

  .camera-tile--info {
    grid-column: span 3;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 18px;
  }

  .camera-tile__head {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 15px;

    .frame-icon {
      color: var(--m3d-text-muted);
    }
  }

  .camera-tile__bar {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 14px 18px;
  }

  .camera-tile__more {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    margin-left: auto;
    border: 0;
    border-radius: 10px;
    background: var(--m3d-surface-raised, transparent);
    color: var(--m3d-text);
    cursor: pointer;
  }

  .camera-tile__note {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .camera-chips {
    display: flex;
    gap: 6px;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .camera-chips__chip {
    flex: none;
    padding: 6px 14px;
    border: 1px solid var(--m3d-border, rgba(127, 127, 127, 0.3));
    border-radius: 999px;
    color: var(--m3d-text-muted) !important;
    font-size: 13px;
    font-weight: 600;
    text-decoration: none;
  }

  .camera-chips__chip--on {
    border-color: var(--m3d-accent);
    background: var(--m3d-accent);
    color: var(--m3d-on-accent, #00201e) !important;
  }

  .camera-kv {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin: 0;

    > div {
      display: flex;
      justify-content: space-between;
      gap: 12px;
    }

    dt {
      flex: none;
      color: var(--m3d-text-muted);
      font-size: 13px;
    }

    dd {
      min-width: 0;
      margin: 0;
      font-size: 13px;
      text-align: right;
      overflow-wrap: anywhere;
    }
  }

  .camera-details--popover {
    position: absolute;
    z-index: 5;
    top: calc(100% - 4px);
    right: 12px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: min(340px, calc(100vw - 48px));
    padding: 16px 18px;
    border-radius: 18px;
    background: var(--m3d-surface);
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.25);
  }

  .cbtn--wide {
    justify-content: center;
  }

  .camera-stage {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 420px;
    overflow: hidden;
    background: #0b0d0e;
  }

  .camera-page .camera-stage.camera-stage--full {
    position: fixed;
    z-index: 100;
    inset: var(--muon-bar-height) 0 0;
    min-height: 0;
    background: #000;
  }

  // A filter on the page would anchor the fixed stage to the old tile area on disconnect.
  // Dim the stale picture alone. The opaque stage catches taps even without a frame.
  .camera-page--full.muon-stale {
    filter: none;
    opacity: 1;
    pointer-events: auto;

    .camera-stage__item, .camera-stage__error {
      filter: grayscale(0.5);
      opacity: 0.55;
    }
  }

  .camera-stage--full {
    .camera-stage__glass {
      right: calc(12px + env(safe-area-inset-right, 0px));
      bottom: var(--camera-bottom);
    }

    .camera-stage__error {
      bottom: calc(52px + var(--camera-bottom));
      overflow-y: auto;
      justify-content: safe center;
    }
  }

  .camera-stage__reach {
    position: absolute;
    top: 66px;
    max-width: min(620px, calc(100% - 24px));
    border-radius: 14px;
    pointer-events: none;

    &:not(:has(.stop-no-way__held)) {
      background: var(--m3d-surface);
    }
  }

  .camera-stage__item {
    width: 100%;
    background: transparent !important;

    // The tile's chips name the camera and its side tile describes the stream.
    :deep(.camera-name),
    :deep(.camera-frames),
    :deep(.camera-fullscreen) {
      display: none;
    }

    :deep(.camera-image) {
      display: block;
      width: 100%;
      max-height: calc(100vh - 230px);
      margin: 0 auto;
      object-fit: contain;
    }
  }

  .camera-stage__live,
  .camera-stage__side,
  .camera-stage__glass {
    position: absolute;
    display: flex;
    align-items: center;
    gap: 8px;
    border-radius: 14px;
    background: rgba(20, 22, 24, 0.62);
    backdrop-filter: blur(10px);
    color: #fff;
    font-size: 13px;
  }

  .camera-stage__live {
    top: 14px;
    left: 14px;
    padding: 7px 12px;

    span:last-child:not(.camera-stage__dot) {
      color: rgba(255, 255, 255, 0.78);
    }
  }

  .camera-stage__side {
    top: 14px;
    right: 14px;
    padding: 4px;
  }

  .camera-stage__glass {
    right: 14px;
    bottom: 14px;
    padding: 4px;
  }

  .camera-stage__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--m3d-danger, #ef4444);
  }

  .camera-stage__chip,
  .camera-stage__pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: #fff;
    font: inherit;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      background: rgba(255, 255, 255, 0.12);
    }
  }

  .camera-stage__error,
  .camera-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    text-align: center;

    span:not(.camera-icon-square) {
      max-width: 420px;
      color: var(--m3d-text-muted);
    }
  }

  .camera-stage__error {
    position: absolute;
    inset: 0;
    justify-content: center;
    padding: 24px;
    background: var(--m3d-surface);
  }

  .camera-empty {
    padding: 72px 16px;
    border-radius: 22px;
    background: var(--m3d-surface);
  }

  .camera-icon-square {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 48px;
    border-radius: 14px;
    background: var(--m3d-surface-raised, rgba(127, 127, 127, 0.15));
    color: var(--m3d-text-muted);
  }

  .camera-icon-square--err {
    color: var(--m3d-danger, #ef4444);
  }

  .camera-page--phone {
    .camera-grid {
      display: block;
    }

    .camera-stage {
      min-height: 220px;
    }

    .camera-stage__item :deep(.camera-image) {
      max-height: calc(100vh - 300px);
    }
  }

  .camera-stage--full .camera-stage__item :deep(.camera-image) {
    max-height: calc(100vh - var(--muon-bar-height));
    max-height: calc(100dvh - var(--muon-bar-height));
  }
</style>

<style lang="scss">
  // Keep the normal content stacking context below the header's detached
  // menus. Remove covered content from layout, including late banners.
  .muon-shell--camera {
    --camera-bottom: calc(12px + env(safe-area-inset-bottom, 0px));
    --camera-room: calc(100dvh - var(--muon-bar-height) - var(--camera-bottom) - 72px);

    .app-rail, .app-tab-bar, .footer,
    .muon-content > :not(.camera-page, .connection-lines) {
      display: none !important;
    }

    .v-app-bar.app-header { z-index: 101 !important; }

    .muon-content > .connection-lines {
      position: fixed;
      z-index: 101;
      bottom: var(--camera-bottom);
      left: calc(12px + env(safe-area-inset-left, 0px));
      display: block;
      max-width: calc(100% - 340px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px));
      max-height: 35dvh;
      overflow: auto;
      overflow-wrap: anywhere;

      > * { margin: 0; }
    }

    // Stack above the bottom glass bar on narrow screens so the first action fits at touch height without covering Exit or Snapshot.
    @media (max-width: 599px) {
      .muon-content > .connection-lines {
        bottom: calc(var(--camera-bottom) + 60px);
        max-width: calc(100% - 24px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px));
        max-height: min(35dvh, var(--camera-room));
      }

      .muon-content .conn-bar {
        flex-wrap: wrap;
        gap: 6px 8px;
        padding: 8px 10px;
      }

      .conn-bar__text span,
      .conn-bar__icon,
      .conn-bar .conn-bar__btn ~ .conn-bar__btn {
        display: none;
      }

      .conn-bar .conn-bar__btn {
        height: auto;
        min-height: 44px;
        padding: 0 12px;
        font-size: 13px;
      }
    }

    .muon-notices__menu, .muon-account__menu {
      position: fixed;
      top: calc(var(--muon-bar-height) + 8px) !important;
      max-height: var(--camera-room) !important;
      overflow-y: auto;
    }

    .stop-notice {
      max-height: var(--camera-room);
      overflow-y: auto;
    }
  }
</style>
