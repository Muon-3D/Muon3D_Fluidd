<template>
  <section
    class="print-cards"
    :data-small="small ? 'true' : undefined"
    data-tid="print-cards"
    aria-label="Print tools"
  >
    <nav class="print-cards__deck">
      <a
        v-for="card in cards"
        :key="card.id"
        class="print-card"
        :href="card.address"
        target="_blank"
        rel="noopener"
        :data-card="card.id"
        :data-tid="`print-card-${card.id}`"
        :aria-label="`${card.name}: ${card.line}, opens in a new tab`"
      >
        <canvas aria-hidden="true" />
        <svg
          class="print-card__icon"
          viewBox="0 0 24 24"
          aria-hidden="true"
        ><path :d="card.icon" /></svg>
        <span class="print-card__copy">
          <span class="print-card__name">{{ card.name }}<svg
            viewBox="0 0 24 24"
            aria-hidden="true"
          ><path d="M6 18 18 6M7 6h11v11" /></svg></span>
          <small>{{ card.line }}</small>
        </span>
      </a>
    </nav>
    <svg
      class="print-cards__route"
      data-route
      aria-hidden="true"
      fill="none"
    />
  </section>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import list from '@/services/suite/muon-products.json'
import { loadDecoration } from '@/util/decoration'
import { afterFirstPaint, sparingData } from '@/services/startup/idle'
import type { PrintersPage } from '@/services/printers-page/model'
import type { Stage } from './print-cards-stage'

const product = (id: string) => list.products.find(p => p.id === id)!

/** The four places a print comes from, in this order. */
export const PRINT_CARDS = [
  { id: 'discover', name: 'Discover', line: 'Find a model', address: product('discover').address, icon: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM16 8l-2 6-6 2 2-6z' },
  { id: 'design', name: 'Design', line: 'Draw a part', address: product('design').address, icon: product('design').icon },
  { id: 'slice', name: 'Slice', line: 'Prepare a print', address: product('slicer').address, icon: product('slicer').icon },
  { id: 'library', name: 'Library', line: 'Your files and projects', address: list.library.address, icon: list.library.icon }
]

/**
 * The four cards at the top of All printers. The links and their words are here from the first paint, at the size they
 * keep; the pictures (print-cards-stage.ts) are fetched once the page has painted and only draw into the cards.
 */
@Component({})
export default class PrintCards extends Vue {
  @Prop({ type: Object, required: true }) readonly page!: PrintersPage
  @Prop({ type: Boolean }) readonly small?: boolean

  readonly cards = PRINT_CARDS
  stage: Stage | null = null
  private gone = false
  private asked = false

  /** Reads what the pictures' rule reads, so that a change reaches them at once. */
  get verdict (): string | null {
    return this.stage ? this.stage.verdict() : null
  }

  get light (): boolean {
    return this.$vuetify?.theme?.dark === false
  }

  mounted () {
    afterFirstPaint(() => this.load())
  }

  beforeDestroy () {
    this.gone = true
    this.stage?.destroy()
  }

  async load () {
    if (this.gone || this.asked || this.small || sparingData() || !navigator.onLine) return
    if (!('ResizeObserver' in window) || !('IntersectionObserver' in window)) return
    this.asked = true
    try {
      const { mountStage } = await loadDecoration('print-cards-stage', () => import('./print-cards-stage'))
      if (this.gone) return
      this.stage = mountStage(this.$el as HTMLElement, {
        page: () => this.page,
        store: this.$store,
        light: () => this.light,
        small: () => !!this.small
      })
    } catch {
      // The links stay as they are.
      this.asked = false
    }
  }

  @Watch('small')
  onSize () {
    this.$nextTick(() => {
      if (this.stage) this.stage.sync()
      else this.load()
    })
  }

  @Watch('verdict')
  @Watch('light')
  onChange () {
    this.stage?.sync()
  }
}
</script>

<style lang="scss" scoped>
  .print-cards {
    position: relative;
    flex: none;
    container-type: inline-size;
  }

  .print-cards__deck {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 16px;
    box-sizing: border-box;
    height: 156px;
    padding-top: 24px;
  }

  .print-card {
    position: relative;
    display: flex;
    min-width: 0;
    overflow: hidden;
    isolation: isolate;
    padding-left: clamp(14px, 1.55cqw, 32px);
    border-radius: 20px;
    background:
      radial-gradient(ellipse 64% 125% at 80% 14%, var(--m3d-accent-soft), transparent),
      var(--m3d-surface);
    box-shadow: inset 0 0 0 0.75px var(--m3d-border);
    color: var(--m3d-text) !important;
    text-decoration: none;

    &:hover { box-shadow: inset 0 0 0 1.25px var(--m3d-accent); }
    &:focus-visible { outline: 2px solid var(--m3d-accent); outline-offset: -3px; }

    // The pictures are behind the words and take no press.
    canvas {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      border-radius: inherit;
      pointer-events: none;
    }
  }

  .print-card__copy {
    position: relative;
    z-index: 1;
    display: grid;
    align-content: center;
    gap: 5px;
    max-width: 45%;
    pointer-events: none;

    small {
      color: var(--m3d-text-muted);
      font-size: 13px;
      line-height: 17px;
      text-wrap: balance;
    }
  }

  .print-card__name {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: clamp(16px, 1.35cqw, 22px);
    font-weight: 650;
    line-height: 1.25;
    white-space: nowrap;

    svg {
      width: 15px;
      height: 15px;
      color: var(--m3d-accent);
    }
  }

  .print-card svg,
  .print-cards__route {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .print-card__icon { display: none; }

  .print-cards__route {
    position: absolute;
    z-index: 1;
    inset: 0;
    display: none;
    width: 100%;
    height: 100%;
    color: var(--m3d-accent);
    pointer-events: none;
  }

  .print-cards[data-still]:not([data-small]) .print-cards__route { display: block; }

  @container (max-width: 1071px) {
    .print-cards__deck { gap: 10px; padding-top: 18px; }

    .print-card {
      align-items: flex-end;
      justify-content: center;
      padding: 0 0 12px;
    }

    .print-card__copy {
      max-width: none;

      small { display: none; }
    }
  }

  @container (max-width: 712px) {
    .print-cards__deck {
      grid-template: repeat(2, minmax(0, 1fr)) / repeat(2, minmax(0, 1fr));
      gap: 8px;
      height: 152px;
      padding-top: 12px;
    }

    .print-card {
      align-items: stretch;
      justify-content: flex-start;
      padding: 0 0 0 12px;
      border-radius: 13px;
    }

    .print-card__name {
      gap: 4px;
      font-size: 14px;

      svg { width: 13px; height: 13px; }
    }
  }

  @container (max-width: 331px) {
    .print-card { padding-left: 10px; }
    .print-card__name svg { display: none; }
    .print-card__name { font-size: 13px; }
  }

  // Shrunk: one row of plain links, no pictures.
  .print-cards[data-small] {
    .print-cards__deck {
      grid-template: 1fr / repeat(4, minmax(0, 1fr));
      gap: 0;
      height: 44px;
      padding: 0;
      border-bottom: 1px solid var(--m3d-border);
    }

    .print-card {
      min-height: 44px;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 0;
      border-radius: 8px;
      background: none;
      box-shadow: none;

      &:hover { background: var(--m3d-surface-2); }

      canvas { display: none; }
    }

    .print-card__icon {
      display: block;
      width: 17px;
      height: 17px;
      color: var(--m3d-accent);
    }

    .print-card__copy {
      max-width: none;
      transform: none !important;

      small { display: none; }
    }

    .print-card__name {
      font-size: 14px;

      svg { display: none; }
    }
  }

  // Over the band (App.vue): the cards come up to the page's usual distance below the bar. The line between them
  // goes with them. Only as the page's first thing: under a note they stay where they are.
  .muon-shell--cards-over-band .print-cards:first-child {
    > .print-cards__deck { margin-top: var(--print-cards-lift, 0px); }

    > .print-cards__route {
      top: var(--print-cards-lift, 0px);
      height: calc(100% - var(--print-cards-lift, 0px));
    }
  }

  .muon-shell--cards-over-band .print-cards:first-child > * { --print-cards-lift: -40px; }

  @container (max-width: 1071px) {
    .muon-shell--cards-over-band .print-cards:first-child > * { --print-cards-lift: -34px; }
  }

  @container (max-width: 712px) {
    .muon-shell--cards-over-band .print-cards:first-child > * { --print-cards-lift: -28px; }
  }

  @media (max-width: 599px) {
    .muon-shell--cards-over-band .print-cards:first-child > * { --print-cards-lift: -8px; }
  }

  .muon-shell--cards-over-band .print-cards[data-small] {
    > .print-cards__deck {
      border-radius: 8px;
      background: var(--m3d-surface);
    }

    &:first-child > * { --print-cards-lift: -16px; }

    // A low page's row has its own margin already.
    &.print-cards--low:first-child > * { --print-cards-lift: -4px; }
  }

  @media (max-width: 599px) {
    .muon-shell--cards-over-band .print-cards[data-small] {
      &:first-child > * { --print-cards-lift: 4px; }
      &.print-cards--low:first-child > * { --print-cards-lift: 16px; }
    }
  }

  @media (max-width: 400px) {
    .print-cards[data-small] {
      .print-card { gap: 4px; }
      .print-card__icon { width: 15px; height: 15px; }
      .print-card__name { font-size: 13px; }
    }
  }
</style>
