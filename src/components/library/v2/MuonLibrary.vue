<template>
  <div
    class="mlib"
    :class="[`mlib--${context}`, { 'mlib--phone': phone }]"
    data-tid="muon-library"
  >
    <!-- Head: the two places, search, filters. No creator row, no page tabs. -->
    <header class="mlib__head">
      <div class="mlib__titles">
        <h1 v-if="context === 'page'">
          Library
        </h1>
        <div
          class="mlib-seg"
          role="tablist"
          aria-label="Library"
        >
          <button
            v-for="t in tabs"
            :key="t.id"
            type="button"
            role="tab"
            class="mlib-seg__btn"
            :class="{ 'mlib-seg__btn--on': tab === t.id }"
            :aria-selected="tab === t.id"
            @click="tab = t.id"
          >
            {{ t.label }}
          </button>
        </div>
      </div>
      <label class="mlib-search">
        <frame-icon
          name="search"
          small
        />
        <input
          v-model="query"
          type="search"
          :placeholder="tab === 'discover' ? 'Search models, makers, tags' : 'Search your prints'"
          aria-label="Search the Library"
        >
      </label>
      <div class="mlib-chips">
        <button
          v-for="c in chips"
          :key="c"
          type="button"
          class="mlib-chip"
          :class="{ 'mlib-chip--on': chip === c }"
          @click="chip = c"
        >
          <frame-icon
            v-if="c === fitsLabel"
            name="check"
            small
          />
          {{ c }}
        </button>
        <span class="mlib-chips__gap" />
        <button
          type="button"
          class="mlib-chip mlib-chip--ghost"
        >
          {{ tab === 'discover' ? 'Popular' : 'Recent' }}
          <svg
            viewBox="0 0 24 24"
            class="mlib-i"
          ><path d="m6 9 6 6 6-6" /></svg>
        </button>
      </div>
    </header>

    <!-- Continue: the last thing you sliced or printed, one tap to print again. -->
    <section
      class="mlib-continue"
      aria-label="Continue"
    >
      <img
        :src="cont.img"
        alt=""
        class="mlib-continue__img"
      >
      <div class="mlib-continue__text">
        <span class="mlib-eyebrow">Continue</span>
        <strong>{{ cont.title }}</strong>
        <span class="mlib-muted">Sliced for M1 · {{ cont.material }} · {{ cont.time }} · {{ cont.grams }} · printed 2 days ago on Walnut</span>
      </div>
      <div class="mlib-continue__acts">
        <button
          type="button"
          class="mlib-btn mlib-btn--primary"
          @click="print(cont.id)"
        >
          <frame-icon
            name="printer"
            small
          />
          Print again{{ printerName ? ` on ${printerName}` : '' }}
        </button>
        <button
          type="button"
          class="mlib-btn"
          @click="open(cont.id)"
        >
          Quick look
        </button>
      </div>
    </section>

    <!-- DISCOVER -->
    <template v-if="tab === 'discover'">
      <section
        v-for="shelf in discoverShelves"
        :key="shelf.id"
        class="mlib-shelf"
      >
        <header class="mlib-shelf__head">
          <h2>{{ shelf.title }}</h2>
          <span class="mlib-muted">{{ shelf.sub }}</span>
          <button
            type="button"
            class="mlib-link"
          >
            See all
          </button>
        </header>
        <div class="mlib-shelf__row">
          <model-card
            v-for="m in shelf.models"
            :key="m.id"
            :model="m"
            :printer-name="printerName"
            @print="print"
            @open="open"
          />
        </div>
      </section>

      <!-- The feed: what people made and shared, newest first. -->
      <section class="mlib-shelf">
        <header class="mlib-shelf__head">
          <h2>From the community</h2>
          <span class="mlib-muted">What people are making on their M1s</span>
        </header>
        <div class="mlib-feed">
          <article
            v-for="p in feed"
            :key="p.id"
            class="mlib-post"
            :class="{ 'mlib-post--tall': p.tall }"
          >
            <header class="mlib-post__by">
              <span
                class="mlib-ava"
                :style="{ background: p.colour }"
              >{{ p.initials }}</span>
              <span><strong>{{ p.who }}</strong> {{ p.verb }} <a
                href="#"
                @click.prevent="open(p.model)"
              >{{ m(p.model).title }}</a></span>
              <span class="mlib-muted mlib-post__when">{{ p.when }}</span>
            </header>
            <button
              type="button"
              class="mlib-post__pic"
              :aria-label="`Quick look at ${m(p.model).title}`"
              @click="open(p.model)"
            >
              <img
                :src="m(p.model).img"
                alt=""
              >
              <span class="mlib-badge mlib-badge--glass">{{ p.printer }}</span>
            </button>
            <p>{{ p.text }}</p>
            <footer class="mlib-post__foot">
              <span class="mlib-stat"><svg
                viewBox="0 0 24 24"
                class="mlib-i"
              ><path :d="heart" /></svg>{{ p.likes }}</span>
              <span class="mlib-stat"><svg
                viewBox="0 0 24 24"
                class="mlib-i"
              ><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>{{ p.comments }}</span>
              <span class="mlib-chips__gap" />
              <button
                type="button"
                class="mlib-btn mlib-btn--sm mlib-btn--tint"
                @click="print(p.model)"
              >
                <frame-icon
                  name="printer"
                  small
                />
                Print this
              </button>
            </footer>
          </article>
        </div>
      </section>
    </template>

    <!-- YOURS -->
    <template v-else>
      <section class="mlib-shelf">
        <header class="mlib-shelf__head">
          <h2>Collections</h2>
          <button
            type="button"
            class="mlib-link"
          >
            <frame-icon
              name="plus"
              small
            /> New
          </button>
        </header>
        <div class="mlib-cols">
          <button
            v-for="c in collections"
            :key="c.id"
            type="button"
            class="mlib-col"
          >
            <span class="mlib-col__mosaic">
              <img
                v-for="id in c.models"
                :key="id"
                :src="m(id).img"
                alt=""
              >
            </span>
            <strong>{{ c.name }}</strong>
            <span class="mlib-muted">{{ c.count }} models</span>
          </button>
        </div>
      </section>
      <section
        v-for="shelf in yourShelves"
        :key="shelf.id"
        class="mlib-shelf"
      >
        <header class="mlib-shelf__head">
          <h2>{{ shelf.title }}</h2>
          <span class="mlib-muted">{{ shelf.sub }}</span>
          <button
            type="button"
            class="mlib-link"
          >
            See all
          </button>
        </header>
        <div class="mlib-shelf__row">
          <model-card
            v-for="x in shelf.models"
            :key="x.id"
            :model="x"
            :printer-name="printerName"
            mine
            @print="print"
            @open="open"
          />
        </div>
      </section>
    </template>

    <library-quick-look
      v-if="looking"
      :model="looking"
      :printer-id="printerId"
      :printer-name="printerName"
      @close="lookId = ''"
      @print="print"
      @queue="queue"
    />
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import ModelCard from './LibraryModelCard.vue'
import LibraryQuickLook from './LibraryQuickLook.vue'
import { MODELS, FEED, COLLECTIONS, YOURS, byId, type LibModel } from './libraryMock'

export const HEART = 'M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z'

/**
 * The Library, one component for library.muon3d.com and for Control's
 * printer page (5 Nov 2026, option 2): shelves, a feed and a quick look.
 * Two places only, Discover and Yours. Print from the card; the host does
 * the send (Control: its upload/start path and confirm dialog).
 */
@Component({ components: { ModelCard, LibraryQuickLook } })
export default class MuonLibrary extends Vue {
  @Prop({ type: String, default: 'page' }) readonly context!: 'page' | 'control'
  @Prop({ type: String }) readonly printerId?: string
  @Prop({ type: String }) readonly printerName?: string
  @Prop({ type: String, default: 'M1' }) readonly printerModel!: string
  @Prop({ type: Object }) readonly buildVolume?: { x: number, y: number, z: number }
  @Prop({ type: String, default: 'discover' }) readonly defaultTab!: 'discover' | 'yours'
  @Prop({ type: String, default: '' }) readonly initialLook!: string

  tab: 'discover' | 'yours' = 'discover'
  query = ''
  chip = ''
  lookId = ''
  heart = HEART
  feed = FEED
  collections = COLLECTIONS
  tabs: Array<{ id: 'discover' | 'yours', label: string }> = [{ id: 'discover', label: 'Discover' }, { id: 'yours', label: 'Yours' }]

  created () {
    this.tab = this.defaultTab
    this.lookId = this.initialLook
    this.chip = this.printerName ? this.fitsLabel : 'All'
  }

  get phone () {
    return this.$vuetify.breakpoint.xsOnly
  }

  get fitsLabel () {
    return `Fits ${this.printerName || 'M1'}`
  }

  get chips () {
    const base = ['All', 'Functional', 'Home', 'Toys', 'Calibration']
    return this.printerName ? [this.fitsLabel, ...base] : ['All', 'Made for M1', ...base.slice(1)]
  }

  get cont () { return byId(YOURS.continueId) }
  get looking (): LibModel | undefined { return this.lookId ? byId(this.lookId) : undefined }

  m (id: string) { return byId(id) }

  get discoverShelves () {
    const pop = [...MODELS].sort((a, b) => b.likes - a.likes)
    return [
      { id: 'popular', title: 'Popular this week', sub: 'Most printed in the last 7 days', models: pop.slice(0, 6) },
      { id: 'm1', title: 'Made for M1', sub: 'Sliced and test-printed on the M1', models: MODELS.filter(x => x.m1).slice(0, 6) }
    ]
  }

  get yourShelves () {
    return [
      { id: 'recent', title: 'Recently sliced', sub: 'Ready to print', models: YOURS.recent.map(byId) },
      { id: 'saved', title: 'Saved', sub: 'From Discover', models: YOURS.saved.map(byId) },
      { id: 'uploads', title: 'Your uploads', sub: 'Shared with the community', models: YOURS.uploads.map(byId) }
    ]
  }

  open (id: string) {
    this.lookId = id
    this.$emit('open-model', id)
  }

  print (modelId: string, printerId = this.printerId) {
    this.$emit('print', { modelId, printerId })
  }

  queue (modelId: string, printerId = this.printerId) {
    this.$emit('queue', { modelId, printerId })
  }
}
</script>

<style lang="scss">
@import './library-v2.scss';
</style>
