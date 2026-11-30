<template>
  <div
    class="mlook"
    role="dialog"
    aria-modal="true"
    :aria-label="model.title"
    @click.self="$emit('close')"
  >
    <div class="mlook__card">
      <div class="mlook__stage">
        <span class="mlib-badge mlib-badge--glass mlook__tag">Quick look</span>
        <button
          type="button"
          class="mlib-btn mlib-btn--icon mlook__close"
          aria-label="Close"
          @click="$emit('close')"
        >
          <frame-icon
            name="x"
            small
          />
        </button>
        <img
          :src="shown"
          alt=""
          class="mlook__img"
        >
        <div class="mlook__strip">
          <button
            v-for="(src, i) in pics"
            :key="i"
            type="button"
            class="mlook__thumb"
            :class="{ 'mlook__thumb--on': pic === i }"
            @click="pic = i"
          >
            <img
              :src="src"
              alt=""
            >
          </button>
        </div>
      </div>

      <div class="mlook__side">
        <header class="mlook__head">
          <h2>{{ model.title }}</h2>
          <button
            type="button"
            class="mlib-btn mlib-btn--icon mlib-btn--sm"
            aria-label="Like"
          >
            <svg
              viewBox="0 0 24 24"
              class="mlib-i"
            ><path :d="heart" /></svg>
          </button>
          <button
            type="button"
            class="mlib-btn mlib-btn--icon mlib-btn--sm"
            aria-label="Save to a collection"
          >
            <svg
              viewBox="0 0 24 24"
              class="mlib-i"
            ><path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" /></svg>
          </button>
        </header>
        <div class="mcard__by">
          <span
            class="mlib-ava mlib-ava--xs"
            :style="{ background: model.authorColour }"
          >{{ model.initials }}</span>
          {{ model.author }}
          <span
            v-if="model.m1"
            class="mlib-badge mlib-badge--ok"
          >Made for M1</span>
          <span
            v-if="model.fits && printerName"
            class="mlib-badge mlib-badge--ok"
          >Fits {{ printerName }}</span>
        </div>
        <div class="mlook__stats">
          <span class="mlib-stat"><svg
            viewBox="0 0 24 24"
            class="mlib-i"
          ><path :d="heart" /></svg>{{ fmt(model.likes) }}</span>
          <span class="mlib-stat"><frame-icon
            name="printer"
            small
          />{{ fmt(model.prints) }} printed</span>
          <span class="mlib-stat">★ {{ model.rating.toFixed(1) }}</span>
        </div>

        <dl class="mlook__specs">
          <div><dt>Material</dt><dd>{{ model.material }}</dd></div>
          <div><dt>Time</dt><dd>{{ model.time }}</dd></div>
          <div><dt>Filament</dt><dd>{{ model.grams }}</dd></div>
          <div><dt>Layer</dt><dd>0.20 mm</dd></div>
          <div><dt>Supports</dt><dd>None</dd></div>
          <div><dt>Plates</dt><dd>1</dd></div>
        </dl>

        <div class="mlook__colours">
          <span class="mlib-muted">Colour</span>
          <span
            v-for="(c, i) in model.colours"
            :key="c"
            class="mlook__dot"
            :class="{ 'mlook__dot--on': i === 0 }"
            :style="{ background: c }"
          />
        </div>

        <div class="mlook__send">
          <span class="mlib-eyebrow">Print on</span>
          <div class="mlib-chips">
            <button
              v-for="p in printers"
              :key="p.id"
              type="button"
              class="mlib-chip"
              :class="{ 'mlib-chip--on': target === p.id }"
              @click="target = p.id"
            >
              <span
                class="mlook__state"
                :class="`mlook__state--${p.state}`"
              />
              {{ p.name }} <span class="mlib-muted">{{ p.detail }}</span>
            </button>
          </div>
        </div>

        <div class="mlook__acts">
          <button
            type="button"
            class="mlib-btn mlib-btn--primary mlook__go"
            @click="$emit(busy ? 'queue' : 'print', model.id, target)"
          >
            <frame-icon
              name="printer"
              small
            />
            {{ busy ? `Add to ${targetName}'s queue` : `Print on ${targetName}` }}
          </button>
          <button
            type="button"
            class="mlib-btn mlib-btn--icon"
            aria-label="More"
          >
            <frame-icon
              name="more"
              small
            />
          </button>
        </div>
        <p
          v-if="busy"
          class="mlib-muted mlook__note"
        >
          {{ targetName }} is printing. This starts when the current job ends, or pick Walnut to start now.
        </p>

        <div class="mlib-chips mlook__tags">
          <span
            v-for="t in model.tags"
            :key="t"
            class="mlib-chip mlib-chip--quiet"
          >#{{ t }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { fmt, MODELS, PRINTERS, type LibModel } from './libraryMock'

const HEART = 'M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z'

/** The big quick look: pictures, the facts that matter, print or queue. */
@Component({})
export default class LibraryQuickLook extends Vue {
  @Prop({ type: Object, required: true }) readonly model!: LibModel
  @Prop({ type: String }) readonly printerId?: string
  @Prop({ type: String }) readonly printerName?: string

  heart = HEART
  fmt = fmt
  pic = 0
  printers = PRINTERS
  target = 'walnut'

  created () {
    this.target = this.printerId || 'walnut'
  }

  // Above the rail and the app bar: out of the page's stacking context.
  mounted () {
    (document.querySelector('[data-app]') ?? document.body).appendChild(this.$el)
  }

  beforeDestroy () {
    this.$el.remove()
  }

  get pics () {
    const others = MODELS.filter(m => m.id !== this.model.id && m.author === this.model.author).slice(0, 3)
    return [this.model.img, ...others.map(m => m.img)]
  }

  get shown () { return this.pics[this.pic] }
  get targetName () { return PRINTERS.find(p => p.id === this.target)?.name ?? 'printer' }
  get busy () { return PRINTERS.find(p => p.id === this.target)?.state === 'printing' }
}
</script>
