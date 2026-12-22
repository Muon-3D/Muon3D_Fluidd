<template>
  <div class="session-camera">
    <canvas
      v-show="!line"
      ref="streamingElement"
      class="session-camera__picture"
      :style="cameraStyle"
    />
    <div
      v-if="line"
      class="session-camera__line"
      data-tid="camera-session-failed"
    >
      <span>{{ line }}</span>
      <button
        v-if="!thumbnail"
        type="button"
        class="cbtn"
        data-tid="camera-session-retry"
        @click="retry"
      >
        Retry
      </button>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Mixins, Prop, Watch } from 'vue-property-decorator'
import CameraMixin from '@/mixins/camera'
import { MAX_FPS, SnapshotFeed, sessionSnapshotPath } from '@/services/camera/session-camera'
import { cameraContext } from '@/services/camera/secure-url'
import { currentLanSession } from '@/services/muon-cloud/wt-route'

/** A thumbnail's picture is renewed only now and then. */
const THUMBNAIL_MS = 5_000

/**
 * A camera of the printer open over WebTransport (KAN-9628): its pictures come through the session and are drawn on a
 * canvas. It asks only while it can be seen. The picture's bitmap is closed as soon as it is drawn.
 */
@Component({})
export default class SessionCamera extends Mixins(CameraMixin) {
  @Prop({ type: Boolean })
  readonly thumbnail?: boolean

  line = ''
  private feed: SnapshotFeed | null = null
  private observer: IntersectionObserver | null = null
  private seen = typeof IntersectionObserver === 'undefined'
  private frames: number[] = []

  mounted () {
    if (typeof IntersectionObserver !== 'undefined') {
      this.observer = new IntersectionObserver(entries => {
        this.seen = entries[entries.length - 1].isIntersecting
        this.checkPlayback()
      })
      this.observer.observe(this.$el)
    }
    this.$emit('playback')
  }

  beforeDestroy () {
    this.observer?.disconnect()
  }

  startPlayback () {
    if (!this.seen || this.line) return this.stopPlayback()
    if (this.feed) return
    const path = sessionSnapshotPath(this.camera, cameraContext(this.$store.state))
    if (!path) return
    this.feed = new SnapshotFeed({
      key: path,
      fetch: () => {
        const session = currentLanSession()
        return session ? session.fetch(path) : Promise.reject(new Error('camera: no session'))
      },
      draw: bitmap => this.draw(bitmap),
      fail: line => {
        this.line = line
        this.feed = null
        this.$emit('failed', line)
      },
      intervalMs: () => this.interval()
    })
    this.feed.start()
  }

  stopPlayback () {
    this.feed?.stop()
    this.feed = null
    this.frames = []
  }

  /** Another camera, or another address: what failed before says nothing about it. (The mixin's watcher ran first.) */
  @Watch('camera')
  onAnotherCamera () {
    if (!this.line) return
    this.line = ''
    this.checkPlayback()
  }

  retry () {
    this.line = ''
    this.checkPlayback()
  }

  private interval (): number {
    if (this.thumbnail) return THUMBNAIL_MS
    const fps = (!document.hasFocus() && this.camera.target_fps_idle) || this.camera.target_fps || MAX_FPS
    return 1000 / Math.min(fps, MAX_FPS)
  }

  private draw (bitmap: ImageBitmap) {
    const canvas = this.streamingElement as unknown as HTMLCanvasElement
    if (canvas.width !== bitmap.width) canvas.width = bitmap.width
    if (canvas.height !== bitmap.height) canvas.height = bitmap.height
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
    // What an <img> says for a picture that has arrived: the frame listeners and the thumbnail hear it.
    canvas.dispatchEvent(new Event('load'))
    this.$emit('drawn')
    const now = Date.now()
    this.frames = [...this.frames.filter(at => now - at < 2_000), now]
    if (this.frames.length > 1) {
      const fps = Math.round((this.frames.length - 1) * 1000 / (now - this.frames[0]))
      this.$emit('frames-per-second', fps.toString().padStart(2, '0'))
    }
  }
}
</script>

<style lang="scss" scoped>
  .session-camera__picture {
    display: block;
    width: 100%;
    height: auto;
    max-height: inherit;
    margin: auto;
    object-fit: contain;
  }

  .session-camera__line {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 24px 16px;
    white-space: normal;
    text-align: center;
    color: rgba(255, 255, 255, 0.8);
    // The camera tile takes no clicks; Retry must.
    pointer-events: auto;
  }
</style>
