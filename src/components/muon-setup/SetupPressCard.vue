<template>
  <!-- Set up, and nobody has pressed the printer's knob since it was new: it opens with the first press. -->
  <setup-step-card
    :flat="flat"
    :eyebrow="eyebrow"
    :title="$t('app.muon.setup.press.title', { name }).toString()"
    :sub="$t('app.muon.setup.press.sub', { name }).toString()"
    data-tid="setup-press"
  >
    <setup-screen-picture
      press
      :label="$t('app.muon.setup.press.picture').toString()"
    />
    <p
      v-if="watched"
      class="setup-press__line"
      role="status"
      data-tid="setup-press-waiting"
    >
      <v-progress-circular
        indeterminate
        size="14"
        width="2"
      />
      {{ $t('app.muon.setup.press.waiting') }}
    </p>
    <p class="setup-press__line">
      {{ $t('app.muon.setup.press.dark') }}
    </p>
    <p
      v-if="late"
      class="setup-press__line"
      data-tid="setup-press-late"
    >
      {{ $t('app.muon.setup.press.late', { name }) }}
    </p>
    <template
      v-if="!watched"
      #footer
    >
      <app-btn
        color="primary"
        data-tid="setup-press-done"
        @click="$emit('pressed')"
      >
        {{ $t('app.muon.setup.press.done') }}
      </app-btn>
    </template>
  </setup-step-card>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import SetupStepCard from './SetupStepCard.vue'
import SetupScreenPicture from './SetupScreenPicture.vue'

/** After this long without a press the card says what else to try. */
const LATE_AFTER_MS = 30000

@Component({ components: { SetupStepCard, SetupScreenPicture } })
export default class SetupPressCard extends Vue {
  @Prop({ type: String, required: true })
  readonly name!: string

  @Prop({ type: String, default: '' })
  readonly eyebrow!: string

  @Prop({ type: Boolean })
  readonly flat!: boolean

  /** The page hears of the press by itself. Not over Bluetooth, which ends with the set-up: then the person says so. */
  @Prop({ type: Boolean, default: true })
  readonly watched!: boolean

  late = false
  private timer: ReturnType<typeof setTimeout> | null = null

  created () {
    this.timer = setTimeout(() => { this.late = true }, LATE_AFTER_MS)
  }

  beforeDestroy () {
    if (this.timer !== null) clearTimeout(this.timer)
  }
}
</script>

<style lang="scss" scoped>
.setup-press__line { margin: 0 0 8px; color: var(--m3d-text-muted); font-size: var(--m3d-text-sm); }
</style>
