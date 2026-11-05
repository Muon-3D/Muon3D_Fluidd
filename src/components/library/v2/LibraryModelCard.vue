<template>
  <article
    class="mcard"
    :data-tid="`mcard-${model.id}`"
  >
    <button
      type="button"
      class="mcard__pic"
      :aria-label="`Quick look at ${model.title}`"
      @click="$emit('open', model.id)"
    >
      <img
        :src="model.img"
        alt=""
        loading="lazy"
      >
      <span
        v-if="model.m1"
        class="mlib-badge mlib-badge--glass mcard__badge"
      >Made for M1</span>
      <span
        v-else-if="!model.sliced"
        class="mlib-badge mlib-badge--glass mcard__badge mlib-badge--quiet"
      >Needs slicing</span>
      <span
        class="mcard__save"
        :class="{ 'mcard__save--on': mine }"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          class="mlib-i"
        ><path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" /></svg>
      </span>
    </button>
    <div class="mcard__act">
      <button
        type="button"
        class="mlib-btn mlib-btn--primary mlib-btn--sm mcard__print"
        @click="$emit('print', model.id)"
      >
        <frame-icon
          name="printer"
          small
        />
        {{ printerName ? `Print on ${printerName}` : 'Print' }}
      </button>
      <button
        type="button"
        class="mlib-btn mlib-btn--sm mlib-btn--icon"
        aria-label="Quick look"
        @click="$emit('open', model.id)"
      >
        <frame-icon
          name="eye"
          small
        />
      </button>
    </div>
    <div class="mcard__meta">
      <strong class="mcard__title">{{ model.title }}</strong>
      <span class="mcard__by">
        <span
          class="mlib-ava mlib-ava--xs"
          :style="{ background: model.authorColour }"
        >{{ model.initials }}</span>
        {{ model.author }}
        <span class="mlib-chips__gap" />
        <span class="mlib-stat"><svg
          viewBox="0 0 24 24"
          class="mlib-i"
        ><path :d="heart" /></svg>{{ fmt(model.likes) }}</span>
      </span>
      <span class="mcard__facts">{{ model.material }} · {{ model.time }} · {{ model.grams }}</span>
    </div>
  </article>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { fmt, type LibModel } from './libraryMock'

const HEART = 'M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z'

/** One model on a shelf: a big picture, Print on <printer> and Quick look. */
@Component({})
export default class LibraryModelCard extends Vue {
  @Prop({ type: Object, required: true }) readonly model!: LibModel
  @Prop({ type: String }) readonly printerName?: string
  @Prop({ type: Boolean, default: false }) readonly mine!: boolean

  heart = HEART
  fmt = fmt
}
</script>
