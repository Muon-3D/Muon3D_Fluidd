<template>
  <div
    class="setup-stage"
    :class="{ password: view === 'pass', beside }"
    aria-hidden="true"
  >
    <div
      class="picture"
      :style="{ transform: placement }"
    >
      <img
        ref="destination"
        :src="still(view)"
        alt=""
        :class="{ concealed: film && !stillReady }"
      >
      <img
        v-if="previous"
        :key="previous"
        class="outgoing"
        :src="still(previous)"
        alt=""
      >
      <video
        v-if="source"
        :key="source"
        ref="camera"
        class="camera"
        :class="{ concealed: !film }"
        muted
        playsinline
        preload="auto"
        :poster="still(film && from || view)"
        :src="movie(source)"
        @ended="complete"
        @error="complete"
      />
      <video
        v-if="showWaves"
        ref="wave"
        muted
        playsinline
        class="wave"
        :src="movie('wave')"
      />
      <div
        class="display"
        :class="{ ready: face === 'ready' }"
        :style="{ transform: matrix, opacity: brightness }"
      >
        <template v-if="face === 'code' && characters">
          <setup-characters
            :characters="characters"
            lcd
          />
          <small class="ask">{{ word('screen.ask') }}</small>
        </template>
        <template v-else-if="face === 'idle'">
          {{ word('product') }}
          <small>{{ word('screen.idle') }}</small>
        </template>
        <template v-else-if="face === 'ready' || face === 'name'">
          <strong :style="{ fontSize: nameSize + 'px' }">{{ name }}</strong>
          <small v-if="face === 'ready'">{{ word('progress.ready') }}</small>
        </template>
        <template v-else-if="face === 'joining' || face === 'joined'">
          <svg
            v-if="face === 'joined'"
            width="86"
            height="66"
          ><path d="M6 34l24 24L80 8" /></svg>
          <span v-else>{{ word('screen.joining') }}</span>
          <small>{{ ssid }}</small>
        </template>
        <template v-else-if="face === 'hotspot'">
          <span>{{ word('screen.hotspot') }}</span>
          <small>{{ word('screen.starts') }}</small>
        </template>
        <template v-else-if="face === 'gate'">
          <span>{{ word('screen.gate') }}</span>
          <small><b>{{ word('screen.decline') }}</b><b>{{ word('screen.allow') }}</b></small>
        </template>
        <span
          v-else-if="face === 'expired' || face === 'press'"
          :class="{ instruction: face === 'press' }"
        >{{ word('screen.' + face) }}</span>
      </div>
      <svg
        v-if="line !== null"
        viewBox="0 0 1600 1600"
        class="ring"
        :class="{ concealed: film, amber }"
      >
        <path
          class="track"
          :d="path"
        />
        <path
          :d="path"
          pathLength="100"
          :style="lineStyle"
        />
      </svg>
      <svg
        v-if="arrow !== 'none' && !film"
        viewBox="0 0 1600 1600"
      >
        <g :transform="knob">
          <path
            v-if="arrow === 'press'"
            class="press"
            d="M0 -250V-96M-46 -142L0 -94L46 -142"
          />
          <g
            v-else
            transform="scale(2.3)"
          >
            <path
              class="turn"
              d="M-96 24Q0 96 92 28M58 30L94 26L90 62M-62 26L-98 22L-94 58"
            />
          </g>
        </g>
      </svg>
    </div>
    <div
      class="veil"
      :class="{ closeup, wide: characters, half: view === 'pass', light }"
    />
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { liteViews } from './lite'
import pictures from '@/assets/setup/meta.json'
import SetupCharacters from './SetupCharacters.vue'
import { nextFilm, ringPath, screenMatrix, stageBox, travel, type Arrow, type Box, type Display, type Film, type View } from './stage'

const faces: Partial<Record<View, Display>> = {
  none: 'dark', dark: 'dark', hot: 'hotspot', join: 'joining', joined: 'joined', name: 'name', account: 'name', ready: 'ready'
}

@Component({ components: { SetupCharacters } })
export default class SetupStage extends Vue {
  @Prop({ type: String, required: true }) readonly view!: View
  @Prop({ type: String, default: null }) readonly characters!: string | null
  @Prop({ type: String, default: '' }) readonly name!: string
  @Prop({ type: Number, default: null }) readonly line!: number | null
  @Prop({ type: String, default: 'none' }) readonly arrow!: Arrow
  @Prop(Boolean) readonly waves!: boolean
  @Prop(Boolean) readonly amber!: boolean
  @Prop(Boolean) readonly beside!: boolean
  @Prop(Boolean) readonly light!: boolean
  @Prop(String) readonly display?: Display
  @Prop(String) readonly ssid?: string
  @Prop(String) readonly entry?: View
  @Prop({ type: Number, default: 0 }) readonly panel!: number

  width = window.innerWidth
  height = window.innerHeight
  motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  reduced = !!this.motion?.matches
  from: View | null = null
  origin: Box | null = null
  stillReady = false
  seconds = 0
  amount = this.line ?? 0
  private frame = 0
  private deadline = 0
  private interval = 0
  private generation = 0
  private settling = false

  word (key: string) { return this.$t('app.muon.stage.' + key) }
  urls: Record<string, string> = {}
  media (file: string) {
    const path = '/src/assets/setup/' + file
    return import.meta.env.DEV ? path : this.urls[path]
  }

  get cameraView () { return import.meta.env.PRINTER_ZIP ? liteViews[this.view] : this.view }
  still (view: View) {
    return this.media((import.meta.env.PRINTER_ZIP ? 'lite-' + liteViews[view] : view) + '.avif')
  }

  movie (id: Film | 'wave') { return this.media(id + '.mp4') }

  get face (): Display {
    if (this.display) return this.display
    if (this.view === 'knob') return this.arrow === 'press' ? 'press' : 'dark'
    if (this.view === 'code') return this.characters ? 'code' : 'gate'
    return faces[this.view] ?? 'idle'
  }

  get nameSize () { return Math.min(this.face === 'ready' ? 88 : 52, 440 / Math.max(1, this.name.length)) }
  get closeup () { return this.cameraView === 'code' || this.cameraView === 'knob' }
  get film () { return !import.meta.env.PRINTER_ZIP && this.from && nextFilm(this.from, this.view) }
  get previous () { return !this.film && this.from }
  get source () {
    if (import.meta.env.PRINTER_ZIP || this.reduced || !this.box.size) return null
    // The keyboard can leave no stage at all. Only request pass-join on a visible transition.
    return this.film || (this.view !== 'pass' && nextFilm(this.view))
  }

  get showWaves () { return !import.meta.env.PRINTER_ZIP && this.waves && !this.reduced && !this.from && !!this.movie('wave') }
  get path () { return ringPath(this.cameraView) }
  get knob () { return `translate(${pictures.still[this.cameraView].knob.map(n => n * 1600).join(' ')})` }

  get lineStyle () {
    return {
      strokeDashoffset: String(100 - this.amount * 100),
      opacity: this.amount ? 1 : 0,
      transitionDuration: this.amount === 1 ? '.9s' : this.amount === 0 ? '.6s' : '3.2s'
    }
  }

  get brightness () {
    return this.film === 'finish' ? Math.max(0, Math.min(1, (this.seconds - 2.6) / 0.9)) : 1
  }

  get matrix () {
    if (!this.film) return screenMatrix(pictures.still[this.cameraView].quad)
    const { quads, fps } = pictures.film[this.film]
    return screenMatrix(quads[Math.min(quads.length - 1, Math.round(this.seconds * fps))])
  }

  get box () {
    return stageBox(this.cameraView, {
      width: this.width,
      height: this.height,
      panel: this.panel,
      beside: this.beside,
      ring: this.line !== null,
      light: this.light,
      characters: !!this.characters
    })
  }

  private lastBox: Box | null = null

  updated () { this.lastBox = this.box }

  get placement () {
    const { x, y, size } = this.box
    if (!this.film || !this.origin) return `translate(${x}px,${y}px) scale(${size / 1600})`
    const t = travel(this.seconds / (this.film === 'finish' ? 2.2 : pictures.film[this.film].seconds))
    const mix = (a: number, b: number) => a + (b - a) * t
    return `translate(${mix(this.origin.x, x)}px,${mix(this.origin.y, y)}px) scale(${mix(this.origin.size, size) / 1600})`
  }

  private sizeObserver?: ResizeObserver

  mounted () {
    if (typeof ResizeObserver !== 'undefined') {
      this.sizeObserver = new ResizeObserver(this.resize)
      this.sizeObserver.observe(this.$el)
    }
    // In development Vite already serves each file directly, without an import per URL.
    if (import.meta.env.PROD) {
      import('./setup-media').then(({ urls }) => { this.urls = urls }).catch(() => this.skip())
    }
    this.motion?.addEventListener?.('change', this.preference)
    window.addEventListener('resize', this.resize)
    this.resize()
    this.lastBox = this.box
    if (this.showWaves) this.pulse()
    // Bluetooth hands off to a fresh frame after the comparison.
    if (!import.meta.env.PRINTER_ZIP && this.entry && nextFilm(this.entry, this.view)) {
      this.lastBox = stageBox(this.entry, { width: this.width, height: this.height, panel: this.panel, light: this.light, characters: true })
      this.change(this.view, this.entry)
    }
  }

  resize () {
    this.width = this.$el.clientWidth || window.innerWidth
    this.height = this.$el.clientHeight || window.innerHeight
  }

  preference () {
    this.reduced = !!this.motion?.matches
    if (this.reduced) this.skip()
  }

  @Watch('showWaves')
  async pulse () {
    window.clearInterval(this.interval)
    if (!this.showWaves) {
      const wave = this.$refs.wave as HTMLVideoElement | undefined
      wave?.pause()
      return
    }
    await this.$nextTick()
    const video = this.$refs.wave as HTMLVideoElement
    if (!video) return
    const play = async () => {
      try {
        video.currentTime = 0
        await video.play()
      } catch {
        if (video === this.$refs.wave) window.clearInterval(this.interval)
      }
    }
    this.interval = window.setInterval(play, 3300)
    play()
  }

  @Watch('view')
  async change (view: View, old: View) {
    this.cancel()
    this.$emit('finishing', false)
    if (import.meta.env.PRINTER_ZIP || this.reduced || !this.box.size || !this.lastBox?.size) return this.updateLine()
    this.from = old
    this.origin = this.lastBox
    const token = this.generation
    const started = performance.now()
    this.deadline = window.setTimeout(this.skip, 900)
    if (!this.film) return
    if (view === 'ready') this.$emit('finishing', true)
    await this.$nextTick()
    if (token !== this.generation) return
    const video = this.$refs.camera as HTMLVideoElement
    try {
      await video.play()
      if (token !== this.generation) return
      const tick = () => {
        if (token !== this.generation) return
        if (video.ended) return this.settle()
        if (performance.now() - started - video.currentTime * 1000 >= 900) return this.skip()
        if (video.currentTime > this.seconds) {
          this.seconds = video.currentTime
          window.clearTimeout(this.deadline)
          this.deadline = window.setTimeout(this.skip, 900)
        }
        this.frame = requestAnimationFrame(tick)
      }
      tick()
    } catch {
      if (token === this.generation) this.skip()
    }
  }

  @Watch('line')
  updateLine () {
    if (!this.from) this.amount = this.line ?? 0
  }

  complete (event: Event) {
    if (event.target !== this.$refs.camera || !this.film) return
    if (event.type === 'ended') this.settle()
    else this.skip()
  }

  private pause () {
    const video = this.$refs.camera as HTMLVideoElement | undefined
    video?.pause()
  }

  private cancel () {
    this.settling = false
    this.generation++
    window.clearTimeout(this.deadline)
    cancelAnimationFrame(this.frame)
    if (this.from) this.pause()
    this.from = null
    this.stillReady = false
    this.seconds = 0
  }

  private async settle () {
    if (this.settling) return
    const still = this.$refs.destination as HTMLImageElement
    if (this.film && still.decode) {
      this.settling = true
      // Freeze the current frame, including on a press. A newer view owns its own handoff.
      const token = ++this.generation
      window.clearTimeout(this.deadline)
      cancelAnimationFrame(this.frame)
      this.pause()
      try {
        await still.decode()
        if (token !== this.generation) return
        this.stillReady = true
        // Give the decoded image a paint under the camera before removing the video.
        this.frame = requestAnimationFrame(() => {
          this.frame = requestAnimationFrame(() => {
            if (token === this.generation) this.finish()
          })
        })
        return
      } catch {
        if (token !== this.generation) return
      }
    }
    this.finish()
  }

  private finish () {
    this.cancel()
    this.updateLine()
  }

  skip () {
    if (!this.from) return
    this.settle()
    this.$emit('finishing', false)
  }

  beforeDestroy () {
    this.sizeObserver?.disconnect()
    this.cancel()
    window.clearInterval(this.interval)
    const wave = this.$refs.wave as HTMLVideoElement | undefined
    wave?.pause()
    this.motion?.removeEventListener?.('change', this.preference)
    window.removeEventListener('resize', this.resize)
  }
}
</script>

<style scoped>
.setup-stage, .veil { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.setup-stage, .picture { background: #07090a; }
.setup-stage { z-index: 0; }
.setup-stage.password {
  --top: 80px;
  clip-path: inset(var(--top) 0 var(--panel));
  --crop: linear-gradient(transparent var(--top), black calc(var(--top) + 14px) var(--fade-start), transparent calc(100% - var(--panel)));
  -webkit-mask-image: var(--crop);
  mask-image: var(--crop);
}
@media (max-height: 699px) {
  .setup-stage.password { --top: 62px; }
}
.beside .veil { display: none; }
.picture, .picture > * {
  position: absolute;
  left: 0;
  top: 0;
  width: 1600px;
  height: 1600px;
  transform-origin: 0 0;
}
.picture {
  isolation: isolate;
  -webkit-mask-image: linear-gradient(90deg, transparent, black 6% 94%, transparent);
  mask-image: linear-gradient(90deg, transparent, black 6% 94%, transparent);
}
.concealed ~ .camera { mix-blend-mode: lighten; }
.wave, .display { mix-blend-mode: screen; }
.concealed { opacity: 0; }
.outgoing { animation: dissolve .9s cubic-bezier(.62,0,.18,1) both; }
@keyframes dissolve { to { opacity: 0; } }
.display {
  width: 480px;
  height: 480px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  overflow: hidden;
  color: #f2f5f5;
  font: 34px 'Krona One', sans-serif;
  text-align: center;
}
.display span { max-width: 320px; font-size: 26px; line-height: 1.5; padding-block: 16px; }
/* The low camera angle compresses the vertical axis by a factor of three. */
.display .instruction { transform: translateY(-22px) scaleY(2.25); text-wrap: balance; line-height: 1.2; }
.display strong { max-width: 85%; overflow-wrap: anywhere; font-weight: 400; }
.display small { max-width: 340px; overflow-wrap: anywhere; margin-top: 12px; color: #8c989a; font: 500 24px system-ui; }
.display .ask { margin-top: 26px; color: #aab5b7; font-size: 20px; }
.display b { display: inline-block; margin: 22px 7px 0; border-radius: 99px; padding: 14px 28px; background: #1c2325; }
.display b + b { background: #80d6d1; color: #04110f; }
.ready { box-shadow: inset 0 0 0 14px #80d6d1, inset 0 0 70px #80d6d173; }
.ready small { color: #80d6d1; font-size: 40px; }
svg { overflow: visible; }
path { fill: none; stroke: #80d6d1; stroke-width: 9; stroke-linecap: round; stroke-linejoin: round; filter: drop-shadow(0 0 10px #80d6d1b3); }
.ring:not(.concealed) { transition: opacity .6s; }
.ring path { stroke-width: 4.5; stroke-dasharray: 100 100; transition: stroke-dashoffset cubic-bezier(.62,0,.18,1), opacity; }
.ring .track { stroke: #ffffff21; stroke-width: 2; stroke-dasharray: none; filter: none; }
.amber path:not(.track) { stroke: #ffb86b; filter: none; }
.press, .turn { animation: press 3s cubic-bezier(.62,0,.18,1) infinite; }
.turn { animation-name: turn; }
@keyframes press {
  0%, 100% { opacity: .4; transform: translateY(-30px); }
  45% { transform: translateY(16px); }
}
@keyframes turn {
  0%, 100% { opacity: .65; transform: translateX(-13px); }
  50% { transform: translateX(13px); }
}
.veil { background: linear-gradient(transparent 46%, #07090a8c 58%, transparent 70%); }
.veil.closeup { background: linear-gradient(transparent var(--fade-start), #07090a var(--fade-end)); }
@media (min-width: 900px) and (orientation: landscape) {
  .setup-stage.password {
    --edge: max(43%, 430px);
    clip-path: inset(0 var(--edge) 0 0);
    --crop: linear-gradient(to left, transparent var(--edge), black calc(var(--edge) + 60px));
  }
  .veil { opacity: 0; transition: opacity .9s cubic-bezier(.62,0,.18,1); }
  .veil.closeup, .veil.half { opacity: 1; background: linear-gradient(90deg,transparent 50%,#07090ad1 60%,#07090a 70%); }
  .veil.wide { background: linear-gradient(90deg,transparent 40%,#07090acc 50%,#07090a 60%); }
  .veil.light { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .picture *, .veil { animation: none !important; transition: none !important; }
}
</style>
