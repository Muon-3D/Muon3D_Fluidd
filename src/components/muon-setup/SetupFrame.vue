<template>
  <div
    class="setup-frame"
    :data-tid="tid"
    :data-screen="state"
    :class="{ light: isLight, wide: characters, stacked, sideways, knob: view === 'knob', ready: view === 'ready', finishing }"
    :style="{ '--panel': panel + 'px' }"
    @click.capture="skip"
    @focusin="keyboardChanged"
    @input="sideways && revealField()"
    @animationend="arrived"
  >
    <setup-stage
      v-if="!stacked || view === 'knob'"
      ref="stage"
      v-bind="$attrs"
      :view="view"
      :characters="characters"
      :panel="panel"
      :beside="sideways"
      :light="isLight"
      @finishing="finishing = $event"
    />
    <header>
      <span>{{ $t(prefix + 'product') }}</span>
      <button
        v-if="closable"
        type="button"
        :data-tid="closeTid"
        :aria-label="$t(prefix + 'close').toString()"
        @click="$emit('close')"
      >
        <svg
          width="16"
          height="16"
          aria-hidden="true"
        >
          <path
            d="M3 3l10 10M3 13L13 3"
            stroke="currentColor"
            stroke-width="1.5"
          />
        </svg>
      </button>
    </header>
    <setup-moving
      v-if="warning"
      ref="notice"
      :can-open="warning.canOpen"
      :key-open="warning.keyOpen"
      key-too
      @open="warning.open"
    />
    <main
      :key="loadFailed ? 'failed' : characters || ''"
      ref="panel"
      aria-live="polite"
      @scroll="fade"
    >
      <template v-if="loadFailed">
        <div class="copy">
          <h1
            ref="heading"
            tabindex="-1"
            role="alert"
          >
            Couldn't load the set-up.
          </h1>
        </div>
        <footer class="setup-primary">
          <button
            type="button"
            @click="reload"
          >
            {{ $t(prefix + 'gate.again') }}
          </button>
        </footer>
      </template>
      <div
        v-else
        :key="state"
        class="copy"
        @scroll="fade"
      >
        <slot name="eyebrow" />
        <h1
          ref="heading"
          tabindex="-1"
        >
          <slot name="title" />
        </h1>
        <div
          v-if="$slots.sub"
          class="sub"
        >
          <slot name="sub" />
        </div>
        <slot name="body">
          <component
            :is="comparison.rows"
            v-if="characters && comparison"
            :characters="characters"
            data-tid="ble-sas"
            tabindex="0"
          />
        </slot>
      </div>
      <div
        v-if="!loadFailed && (setupConnection || unreachable !== undefined)"
        class="connection"
        role="status"
        :data-tid="connection ? 'setup-reconnecting' : unreachable ? 'setup-unreachable' : null"
      >
        {{ connection || unreachable }}
      </div>
      <footer
        v-if="!loadFailed && ($slots.main || $slots.quiet || $slots.links)"
        :key="'actions-' + state"
        @scroll="fade"
      >
        <div class="actions">
          <div
            v-if="$slots.main"
            class="setup-primary"
          >
            <slot name="main" />
          </div>
          <slot name="quiet" />
        </div>
        <div
          v-if="$slots.links"
          class="links"
        >
          <slot name="links" />
        </div>
      </footer>
    </main>
    <div
      class="progress"
      role="progressbar"
      :aria-label="$t(prefix + 'progress.' + steps[step]).toString()"
      :aria-valuetext="position"
      aria-valuemin="1"
      :aria-valuemax="steps.length"
      :aria-valuenow="step + 1"
    >
      <span
        v-for="(key, i) in steps"
        :key="key"
        :class="{ done: i <= step, current: i === step }"
      >
        {{ $t(prefix + 'progress.' + key) }}
      </span>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { loadStage, loadWalk } from './load-walk'
import { leavePageAfterStops } from '@/services/control/leave-page'
import SetupMoving from './SetupMoving.vue'
import type { comparison } from './comparison'
import type SetupStage from './SetupStage.vue'
import type { View } from './stage'

@Component({
  inheritAttrs: false,
  inject: { setupConnection: { default: null }, comparison: { default: null }, setupWarning: { default: null } },
  components: { SetupMoving, SetupStage: async () => (await loadStage())?.default ?? Vue.extend({ render: h => h() }) }
})
export default class SetupFrame extends Vue {
  @Prop({ type: String, required: true }) readonly view!: View
  @Prop(String) readonly tid?: string
  @Prop({ type: Boolean, default: true }) readonly closable!: boolean
  @Prop(Boolean) readonly suspended!: boolean
  @Prop(String) readonly position?: string
  @Prop(String) readonly closeTid?: string
  @Prop(String) readonly screen?: string
  @Prop({ type: String, default: null }) readonly characters!: string | null
  @Prop({ type: Number, default: 0 }) readonly step!: number
  @Prop({ type: Boolean, default: undefined }) readonly light?: boolean

  declare readonly comparison: typeof comparison | null
  declare readonly setupWarning: (() => { canOpen: boolean, keyOpen: boolean, open: () => void } | null) | null

  get warning () { return this.setupWarning?.() }
  private landscape = window.matchMedia?.('(max-height: 460px) and (orientation: landscape)')
  sideways = !!this.landscape?.matches
  get stacked () { return this.sideways || !!(this.characters && this.warning) }
  get isLight () { return this.light ?? (this.$vuetify?.theme?.dark === false) }

  @Prop(Boolean) readonly loadFailed!: boolean
  @Prop(String) readonly unreachable?: string
  declare readonly setupConnection: (() => string) | null
  get connection () { return this.setupConnection?.() }

  private gone = false

  reload () {
    // A new document forgets Safari's failed module and picks up a new deploy.
    leavePageAfterStops(() => window.location.reload(), () => !this.gone && this.loadFailed)
  }

  readonly prefix = 'app.muon.stage.'
  readonly steps = ['find', 'yours', 'wifi', 'name', 'account', 'ready']
  panel = 0
  finishing = false
  private observer?: ResizeObserver

  get language () {
    const locale = this.$i18n?.locale
    return locale && this.$i18n.availableLocales.includes(locale) ? locale : 'en'
  }

  @Watch('language', { immediate: true })
  async translate (language: string) {
    if (language === 'en') return
    try {
      const { loadStageWords } = await import('./stage-translations')
      await loadStageWords(language)
    } catch { /* The bundled English copy is always usable. */ }
  }

  get state () { return this.loadFailed ? 'failed' : this.screen || this.view }

  mounted () {
    loadWalk()
    this.measure()
    this.focus()
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(this.measure)
      this.observer.observe(this.$el)
      this.observer.observe(this.$refs.panel as HTMLElement)
      this.observer.observe(this.$el.querySelector('.progress')!)
      this.observer.observe(this.$el.querySelector('header span')!)
    }
    this.landscape?.addEventListener?.('change', this.rotate)
    window.visualViewport?.addEventListener('resize', this.keyboardChanged)
    window.visualViewport?.addEventListener('scroll', this.viewport)
    this.viewport()
  }

  updated () { this.measure() }

  rotate () {
    this.sideways = !!this.landscape?.matches
    this.finishing = false
  }

  private keyboardTimer?: number

  keyboardChanged () {
    this.viewport()
    // WebKit can finish panning the layout viewport after the resize event.
    window.clearTimeout(this.keyboardTimer)
    this.keyboardTimer = window.setTimeout(this.viewport, 300)
  }

  viewport () {
    const viewport = window.visualViewport
    const shell = this.$el.closest<HTMLElement>('.setup-shell')
    if (!shell || !viewport) return this.revealField()
    shell.style.setProperty('--window-height', viewport.height + 'px')
    shell.style.setProperty('--window-top', viewport.offsetTop + 'px')
    shell.classList.toggle('short-window', viewport.height < 430)
    this.revealField()
  }

  revealField () {
    const input = document.activeElement
    if (!input || !this.$el.contains(input) || !input.matches('input')) return
    const group = input.closest<HTMLElement>('.muon-setup-steps__join, form')
    const copy = group?.closest<HTMLElement>('.copy')
    if (!copy || !group) return
    if (this.sideways) {
      // The fixed shell scrolls the whole setup page, including its header.
      const shell = input.closest<HTMLElement>('.setup-shell') ?? this.$el
      const field = (input.closest('.v-input__slot') ?? input).getBoundingClientRect()
      const viewport = window.visualViewport
      const top = viewport?.offsetTop ?? shell.getBoundingClientRect().top
      const height = viewport?.height ?? shell.clientHeight
      if (field.bottom > top + height - 8 || field.top < top + 8) {
        shell.scrollTop += (field.top + field.bottom - height) / 2 - top
      }
      return
    }
    const bottom = group.getBoundingClientRect().bottom - copy.getBoundingClientRect().bottom
    if (bottom > 0) copy.scrollTop += bottom + 24
    if (input.getBoundingClientRect().top < copy.getBoundingClientRect().top) input.scrollIntoView?.({ block: 'nearest' })
  }

  measure () {
    const panel = this.$refs.panel as HTMLElement
    if (!panel) return
    const notice = (this.$refs.notice as Vue | undefined)?.$el as HTMLElement | undefined
    if (notice && !this.stacked) {
      this.observer?.observe(notice)
      panel.style.setProperty('--notice', notice.offsetTop + notice.offsetHeight + 8 + 'px')
    } else panel.style.removeProperty('--notice')
    const areas = Array.from(panel.children) as HTMLElement[]
    // Use the actual translated lines, including the printer name and text zoom.
    // Give up picture space, then shrink the copy, then the two rows.
    delete panel.dataset.fit
    panel.style.removeProperty('--available-row')
    const rows = panel.querySelector<HTMLElement>('.characters')
    if (rows && !this.stacked) {
      // A long translation can change the contents without resizing the panel.
      areas.forEach(el => this.observer?.observe(el))
      this.comparison?.fit(panel, areas, rows)
      this.showMore(panel)
    } else if (this.stacked) {
      for (const el of [panel, ...areas]) {
        el.classList.remove('more')
        el.removeAttribute('tabindex')
      }
    } else {
      areas.forEach(this.showMore)
      if (!this.suspended) this.revealField()
    }
    if (this.sideways && !this.suspended) this.revealField()
    this.panel = panel.offsetHeight
    const progress = this.$el.querySelector<HTMLElement>('.progress')!
    const clipped = Array.from(progress.children).some(el => el.scrollWidth > el.clientWidth)
    progress.classList.toggle('line-only', clipped)
  }

  arrived (event: AnimationEvent) {
    if (event.animationName === 'setup-arrive' || event.animationName.startsWith('settle')) this.measure()
  }

  fade (event: Event) { this.showMore(event.currentTarget as HTMLElement) }

  showMore (el: HTMLElement) {
    // Ignore ink overflow and the translation during arrival.
    const last = el.lastElementChild as HTMLElement | null
    const end = last ? last.offsetTop + last.offsetHeight : 0
    const scrolls = end > el.clientHeight + 1
    el.classList.toggle('more', scrolls && el.scrollTop + el.clientHeight + 1 < end)
    const heading = el.querySelector('h1')
    el.classList.toggle('fade', !heading || heading.offsetTop + heading.offsetHeight <= el.scrollTop + el.clientHeight - 22)
    if (scrolls) el.tabIndex = 0
    else el.removeAttribute('tabindex')
  }

  @Watch('warning')
  showNotice (notice: unknown, previous: unknown) {
    if (notice && !previous) this.$nextTick(this.scrollToTop)
  }

  scrollToTop () {
    this.$el.scrollTop = 0
    const shell = this.$el.closest('.setup-shell')
    if (shell) shell.scrollTop = 0
  }

  @Watch('state')
  focus () {
    this.finishing = false
    this.$nextTick(() => {
      if (this.sideways) this.scrollToTop()
      this.measure()
      const target = this.$el.querySelector<HTMLElement>('.muon-setup-steps__join input') ?? this.$refs.heading as HTMLElement
      target?.focus({ preventScroll: true })
    })
  }

  skip () {
    const stage = this.$refs.stage as SetupStage | undefined
    stage?.skip?.()
  }

  beforeDestroy () {
    this.gone = true
    window.clearTimeout(this.keyboardTimer)
    this.landscape?.removeEventListener?.('change', this.rotate)
    this.observer?.disconnect()
    window.visualViewport?.removeEventListener('resize', this.keyboardChanged)
    window.visualViewport?.removeEventListener('scroll', this.viewport)
  }
}
</script>

<style>
html.setup-open, html.setup-open body {
  height: 100dvh;
  overflow: hidden !important;
  overscroll-behavior: none;
  background: #07090a !important;
}
html.setup-open .v-application--wrap { min-height: 100dvh; }
.setup-shell {
  position: fixed;
  inset: var(--window-top, 0px) 0 auto;
  height: min(100dvh, var(--window-height, 100dvh));
  overscroll-behavior: none;
  overflow: auto;
  display: flex;
  flex-direction: column;
  background: #07090a;
}
.setup-shell .setup-frame {
  position: relative;
  flex: 1 0 0;
  min-height: 0;
}
.setup-shell.short-window .setup-frame:not(.wide, .stacked):has(input) main {
  max-height: calc(100% - 46px);
  padding-block: 8px;
}
.setup-shell.short-window .setup-frame:has(input) header { padding-block: 4px; }
.setup-shell.short-window .setup-frame:has(input) .progress { top: 42px; }
.setup-shell.short-window .setup-frame:has(input) footer { margin-top: 6px; }
@media (min-width: 900px) and (min-height: 461px) and (orientation: landscape) {
  .setup-frame.wide:not(.light) main[data-fit] { max-height: calc(100% - 150px); }
}
.setup-frame {
  --ink: #f4f6f6;
  z-index: 1;
  --muted: #8d999b;
  --field: #ffffff11;
  --line: #ffffff21;
  --accent: #80d6d1;
  --on-accent: #04110f;
  --warning: #ffb86b;
  --travel: cubic-bezier(.62,0,.18,1);
  --arrival: cubic-bezier(.16,1,.3,1);
  --fade-start: calc(100% - var(--panel) - 40px);
  --fade-end: calc(100% - var(--panel) + 12px);
  position: fixed;
  inset: 0;
  background: #07090a;
  color: var(--ink);
  font: 1rem/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
  overflow-wrap: anywhere;
  overflow: hidden;
  -webkit-font-smoothing: antialiased;
}
.setup-frame *, .setup-frame *::before, .setup-frame *::after { box-sizing: border-box; }
.setup-frame button {
  cursor: pointer;
  line-height: 1.3;
  font-family: inherit;
  font-size: 1rem;
  font-weight: 600;
  color: inherit;
  border: none;
  background: none;
  white-space: normal;
  max-width: 100%;
  overflow-wrap: anywhere;
  transition: transform .35s var(--arrival);
}
.setup-frame button:disabled { opacity: .5; cursor: default; }
.setup-frame button:active { transform: scale(.97); }
.setup-frame :focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.setup-frame h1[tabindex="-1"]:focus { outline: none !important; }
.setup-frame header {
  position: absolute;
  inset: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 20px;
  z-index: 1;
  pointer-events: none;
  font: .75rem 'Krona One', sans-serif;
  letter-spacing: .04em;
}
.setup-frame header button {
  display: grid;
  padding: 0;
  place-items: center;
  pointer-events: auto;
  background: var(--field);
  color: var(--muted);
  width: 36px;
  height: 36px;
  border-radius: 50%;
}
.setup-frame main {
  position: absolute;
  inset: auto 0 0;
  display: flex;
  flex-direction: column;
  max-height: calc(100% - 184px);
  padding: 0 24px max(30px, env(safe-area-inset-bottom));
  text-align: center;
}
.setup-frame.light main {
  --ink: #0f1719;
  --muted: #586467;
  --field: #e9eded;
  --line: #0f171924;
  --accent: #1e7f79;
  --on-accent: white;
  --warning: #a54a08;
  color: var(--ink);
  background: #f6f7f7;
  border-radius: 28px 28px 0 0;
  padding-top: 24px;
}
.setup-frame .copy, .setup-frame footer {
  overflow: auto;
  position: relative;
  padding: 6px;
  margin-inline: -6px;
  margin-bottom: -6px;
  scroll-padding: 6px;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
.setup-frame .copy { margin-top: -6px; }
.setup-frame.wide .copy { padding-block: 0; margin-block: 0; }
.setup-frame:not(.wide, .stacked) .more.fade:not(:has(:is(button, a, input, select):focus)) {
  -webkit-mask-image: linear-gradient(black 0 calc(100% - 22px), transparent);
  mask-image: linear-gradient(black 0 calc(100% - 22px), transparent);
}
.setup-frame .copy { min-height: 0; scroll-padding-bottom: 24px; }
.setup-frame .copy:focus-visible { outline-offset: -2px; }
.setup-frame .note, .setup-frame [role="alert"] { margin-top: 14px; font-size: .9375rem; color: var(--muted); }
.setup-frame [role="alert"] { color: var(--warning); }
.setup-frame ol, .setup-frame ul { text-align: left; margin: 16px 0 0; }
.setup-frame li { padding: 10px 0; border-top: 1px solid var(--line); }
.setup-frame .actions a { color: var(--muted); padding: 10px 6px; text-decoration: none; }
.setup-frame h1 {
  color: inherit;
  font-size: 2rem;
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -.026em;
  text-wrap: balance;
  margin: 0;
}
.setup-frame .sub { font-size: 1rem; line-height: 1.45; color: var(--muted); margin-top: 10px; text-wrap: pretty; }
.setup-frame footer { flex-shrink: 0; max-height: 48vh; margin-top: 22px; }
.setup-frame .connection {
  flex: none;
  height: 1.375rem;
  font-size: .875rem;
  line-height: 1.375rem;
  color: var(--muted);
  white-space: nowrap;
  overflow: auto hidden;
}
.setup-frame main .connection + footer { margin-top: 4px; }
.setup-frame .actions { display: flex; flex-direction: column; gap: 12px; }
.setup-frame .actions > * { min-width: 0; max-width: 100%; }
.setup-frame .actions button { min-height: 44px; padding: 5px 6px; color: var(--muted); font-weight: 500; }
.setup-frame .setup-primary button, .setup-frame .setup-primary a, .setup-frame .actions button.setup-secondary {
  display: flex; align-items: center; justify-content: center;
  min-height: 54px;
  padding: 8px 30px;
  width: 100%;
  border-radius: 99px;
  background: var(--accent);
  color: var(--on-accent);
  font-weight: 600;
  font-size: 1.0625rem;
}
.setup-frame .actions button.setup-secondary { background: var(--field); color: var(--ink); }
.setup-frame .links { color: var(--muted); font-size: .875rem; margin-top: 12px; }
.setup-frame .links button { min-height: 32px; font-size: inherit; color: var(--accent); }
.setup-frame.ready h1 { font-size: 4.25rem; line-height: 1; letter-spacing: -.045em; }
.setup-frame.light.ready h1 { font-size: 3.75rem; }
.setup-frame .progress {
  position: absolute;
  z-index: 1;
  display: flex;
  justify-content: center;
  left: 0;
  right: 0;
  top: 70px;
  gap: 5px;
  pointer-events: none;
}
.setup-frame .progress span {
  white-space: nowrap;
  overflow: hidden;
  min-height: 2px;
  width: 22px;
  background: linear-gradient(var(--line), var(--line)) top / 100% 2px no-repeat;
  font-size: 0;
  text-align: center;
  color: var(--muted);
  position: relative;
}
.setup-frame .progress span::after {
  content: '';
  position: absolute;
  inset: 0 auto auto 0;
  height: 2px;
  background: var(--accent);
  width: 0;
  transition: width 1.1s var(--travel);
}
.setup-frame .progress .done::after { width: 100%; }
.setup-frame .progress .current { color: var(--ink); }
.setup-frame .progress.line-only span { color: transparent; }
@media (max-height: 699px) {
  .setup-frame header { padding: 12px 18px; }
  .setup-frame .progress { top: 56px; }
  .setup-frame main { padding: 0 20px max(16px, env(safe-area-inset-bottom)); max-height: calc(100% - min(150px, 25vh)); }
  .setup-frame .sub { margin-top: 6px; font-size: .875rem; }
  .setup-frame footer { margin-top: 12px; }
  .setup-frame .setup-primary button { min-height: 48px; }
}
@media (max-height: 699px), (max-width: 340px) {
  .setup-frame h1 { font-size: 1.6875rem; }
}
@media (max-width: 340px) {
  .setup-frame main { padding-left: 16px; padding-right: 16px; }
}
@media (min-width: 900px) and (min-height: 461px) and (orientation: landscape) {
  .setup-frame header { padding: 34px 44px; font-size: .875rem; }
  .setup-frame header button { width: 40px; height: 40px; }
  .setup-frame main {
    inset: 50% clamp(24px, 7vw, 200px) auto auto;
    transform: translateY(-50%);
    width: clamp(360px, 33vw, 560px);
    max-height: calc(100% - 170px);
    text-align: left;
    padding: 0;
  }
  .setup-frame.wide main { right: 4.1667vw; width: min(45.8333vw, 660px); }
  .setup-frame h1 { font-size: clamp(2.5rem, 3.62vw, 3.25rem); letter-spacing: -.032em; }
  .setup-frame .sub { font-size: 1.1875rem; margin-top: 16px; }
  .setup-frame footer { margin-top: 36px; }
  .setup-frame .actions { flex-flow: row wrap; align-items: center; gap: 12px; }
  .setup-frame .actions button.setup-secondary { width: auto; }
  .setup-frame .links { margin-top: 18px; }
  .setup-frame .progress { inset: auto 44px 30px; gap: 8px; }
  .setup-frame .progress span { width: 96px; padding-top: 11px; font-size: .75rem; }
  .setup-frame.light header button { background: #7f7f7f38; color: #586467; }
  .setup-frame.light main {
    inset: 16px 16px 16px auto;
    width: min(calc(42.36vw - 16px), 680px);
    min-width: 400px;
    max-height: none;
    transform: none;
    padding: 68px min(3.61vw, 52px);
    justify-content: safe center;
    border-radius: 30px;
  }
  .setup-frame.light .progress { right: max(42.36vw, 416px); }
  .setup-frame.light.wide main { width: min(calc(48.611vw - 16px), 700px); padding-inline: min(calc(1.389vw - 8px), 20px); }
  .setup-frame.light.wide .progress { right: 50%; }
  .setup-frame.ready main {
    inset: auto 16px 74px;
    width: auto;
    transform: none;
    text-align: center;
    max-height: 55%;
  }
  .setup-frame.ready h1 { font-size: 7rem; }
  .setup-frame.ready .sub { font-size: 1.5rem; margin-top: 6px; }
  .setup-frame.ready footer, .setup-frame.wide footer { margin-top: 28px; }
  .setup-frame.ready .actions { justify-content: center; gap: 22px; }
  .setup-frame.light.ready main { bottom: 16px; min-height: 37.33%; padding: 20px; }
  .setup-frame.light.ready h1 { font-size: 7rem; }
  .setup-frame.light.ready .progress { inset: 44px 14% auto; }
  .setup-frame.light.ready header button { color: #8d999b; }
}
@media (min-width: 900px) and (min-height: 461px) and (orientation: landscape) and (max-height: 520px) {
  .setup-frame header { padding: 12px 24px; }
  .setup-frame main { max-height: calc(100% - 120px); }
  .setup-frame.light main { padding-block: 44px 24px; }
  .setup-frame .progress { bottom: 16px; }
  .setup-frame .progress span { font-size: 0; padding: 0; }
  .setup-frame footer { max-height: 40vh; margin-top: 10px; }
}
@media (max-height: 420px) {
  .setup-frame main { padding-bottom: 10px; }
  .setup-frame.light:not(.ready) main { padding-top: 12px; }
  .setup-frame footer { max-height: 38vh; margin-top: 8px; }
}
@media (max-width: 899px), (orientation: portrait) {
  .setup-frame.wide main { max-height: calc(100% - 82px); }
  .setup-frame.wide main[data-fit] { max-height: calc(100% - 64px); }
  .setup-frame.wide header { padding-block: 10px; }
  .setup-frame.wide .progress { top: 52px; }
}
.setup-frame.wide main { overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: thin; }
.setup-frame.wide main > :is(.copy, footer) { flex: none; overflow: visible; max-height: none; margin-bottom: 0; }
.setup-frame.wide main[data-fit] { padding-bottom: max(10px, env(safe-area-inset-bottom)); }
.setup-frame.wide main[data-fit] footer { margin-top: 10px; }
.setup-frame.wide main[data-fit] .links { margin-top: 6px; }
.setup-frame.wide main[data-fit] .characters { margin-block: 6px 0; }
.setup-frame.wide main[data-fit]:not(:where([data-fit="room"])) h1 { font-size: min(1.6875rem, 30px); }
.setup-frame.wide main[data-fit]:not(:where([data-fit="room"])) .sub { font-size: min(1rem, 19px); line-height: 1.25; margin-top: 6px; }
.setup-frame.wide main[data-fit]:not(:where([data-fit="room"])) .links { font-size: min(.875rem, 18px); }
.setup-frame.wide main[data-fit]:not(:where([data-fit="room"])) .actions button { font-size: min(1.0625rem, 24px); padding: 6px 10px; }
.setup-frame.wide main:is([data-fit="small"], [data-fit="minimum"]) h1 { font-size: 21px; }
.setup-frame.wide main:is([data-fit="small"], [data-fit="minimum"]) .sub { font-size: 15px; }

.setup-frame.wide main[data-fit="minimum"] .actions button { font-size: 17px; min-height: 44px; }
.setup-frame.wide main[data-fit="minimum"] .links { font-size: 14px; }
@media (max-height: 500px) and (max-width: 500px) {
  .setup-frame.wide main[data-fit="minimum"] { max-height: calc(100% - 48px); padding: 4px 12px; }
  .setup-frame.wide main[data-fit="minimum"] h1 { font-size: 18px; }
  .setup-frame.wide main[data-fit="minimum"] .sub { font-size: 14px; }
  .setup-frame.wide .progress { top: 43px; }
  .setup-frame.wide header { padding-block: 4px; }
}
/* The live warning overlays the stage. Only constrain the copy if it would overlap. */
.setup-frame .setup-moving {
  position: absolute;
  inset: 78px 12px auto;
  z-index: 1;
  overflow-wrap: anywhere;
  margin: 0 auto;
  max-width: 660px;
  background: #191c1d;
  color: var(--ink);
  font-size: .9375rem;
  line-height: 1.35;
}
.setup-frame .setup-moving button { line-height: 1.25; min-height: 44px; padding: 4px 8px; border-radius: 8px; background: var(--accent); color: var(--on-accent); white-space: normal; font-size: inherit; }
@media (max-height: 699px) {
  .setup-frame .setup-moving { top: 60px; inset-inline: 6px; padding: 6px; gap: 4px; font-size: .875rem; line-height: 1rem; }
}
@media (max-width: 899px), (orientation: portrait), (max-height: 460px) {
  .setup-frame:not(.stacked):has(.setup-moving) { flex-basis: 0; overflow-y: auto; scroll-padding-bottom: 12px; }
  .setup-frame:not(.stacked) .setup-moving ~ main {
    top: max(var(--notice), 100% - var(--panel));
    bottom: auto;
    max-height: max(220px, 100% - var(--notice));
  }
  .setup-frame:not(.stacked) .setup-moving ~ main footer { max-height: min(48vh, max(56px, 100dvh - var(--notice) - 120px)); }
}
@media (min-width: 900px) and (min-height: 461px) and (orientation: landscape) {
  .setup-frame .setup-moving { top: 86px; left: 24px; right: max(43vw, 422px); max-height: calc(100% - 88px); overflow: auto; }
}
/* Keep the warning and comparison together. Short landscape pages use the same flow. */
.setup-frame.stacked {
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}
.setup-frame.stacked > * { flex: none; }
.setup-frame.stacked header { position: static; order: -3; }
.setup-frame.stacked .progress { position: static; order: -2; margin-bottom: 6px; }
.setup-frame.stacked .setup-moving { order: -1; }
.setup-frame.stacked .setup-moving, .setup-frame.stacked:is(.wide, .sideways) main {
  position: static;
  transform: none;
  overflow: visible;
  width: 100%;
  min-width: 0;
  max-width: 660px;
  max-height: none;
  margin: 0 auto;
}
.setup-frame.stacked:is(.wide, .sideways) main { padding: 16px; text-align: center; }
.setup-frame.stacked main > :is(.copy, footer) { flex: none; overflow: visible; max-height: none; margin-bottom: 0; }
.setup-frame.stacked .actions { flex-direction: column; }
.setup-frame.stacked .actions button { width: 100%; }

@media (max-height: 460px) and (orientation: landscape) {
  /* Include the language picker and any status lines in the same scroll. */
  .setup-shell .setup-frame.sideways, .setup-shell .walk, .setup-shell .new-printer__walk {
    flex: 1 0 auto;
    overflow: visible;
  }
  .setup-frame.sideways header { padding-block: 4px; }
  .setup-frame.sideways .connection { height: 1.125rem; line-height: 1.125rem; }
  .setup-frame.sideways footer { padding-block: 0; margin-top: 10px; }
  .setup-frame.sideways .setup-moving { max-width: calc(100% - 16px); font-size: min(.875rem, 22px); line-height: 1.2; }
  .setup-frame.stacked.sideways main { padding: 10px 20px max(12px, env(safe-area-inset-bottom)); }
  .setup-frame.sideways.wide main { --available-row: 48px; }
  .setup-frame.sideways.wide h1 { font-size: min(1.6875rem, 30px); }
  .setup-frame.sideways.wide .sub { font-size: min(1rem, 19px); }
  .setup-frame.sideways.wide header + main .actions { flex-flow: row wrap; justify-content: center; }
  .setup-frame.sideways.wide header + main .actions button.setup-secondary { width: auto; }
  .setup-frame.sideways.knob {
    display: grid;
    grid-template-columns: min(32%, 220px) minmax(0, 1fr);
    align-content: start;
  }
  .setup-frame.sideways.knob > :is(header, .progress, .setup-moving) { grid-column: 1 / -1; }
  .setup-frame.sideways.knob .setup-stage { position: relative; height: clamp(128px, 50dvh, 200px); }
  .setup-frame.sideways.knob main { grid-column: 2; }
}
.setup-frame .copy > :not(.characters), .setup-frame footer { animation: setup-arrive .9s var(--arrival) both; }
.setup-frame .copy > :nth-child(2) { animation-delay: .07s; }
.setup-frame .copy > :nth-child(3), .setup-frame footer { animation-delay: .14s; }
.setup-frame.finishing .copy h1 { animation: setup-name 1.6s var(--arrival) 2.7s both; }
.setup-frame.finishing .copy > :not(h1) { animation-delay: 3.2s; animation-duration: 1.1s; }
@keyframes setup-arrive { from { opacity: 0; transform: translateY(16px); filter: blur(7px); } }
@keyframes setup-name { from { opacity: 0; letter-spacing: .06em; filter: blur(16px); } }
@media (prefers-reduced-motion: reduce) {
  .setup-frame *, .setup-frame *::after { animation: none !important; transition: none !important; }
}
</style>
