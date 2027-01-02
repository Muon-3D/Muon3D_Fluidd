<template>
  <!-- Set up, and nobody has pressed the printer's knob since it was new: it opens with the first press. -->
  <setup-frame
    view="knob"
    screen="press"
    arrow="press"
    :step="5"
    :closable="closable"
    :close-tid="closeTid"
    tid="setup-press"
    @close="$emit('close')"
  >
    <template #title>
      {{ $t('app.muon.stage.press.title', { name }) }}
    </template>
    <template #sub>
      {{ $t('app.muon.stage.press.sub') }}
    </template>
    <template #body>
      <div class="note">
        {{ $t('app.muon.stage.extra.press', { name }) }}
      </div>
      <div
        v-if="watched"
        class="note"
        role="status"
        data-tid="setup-press-waiting"
      >
        <v-progress-circular
          indeterminate
          size="14"
          width="2"
        />
        {{ $t('app.muon.stage.press.waiting') }}
      </div>
      <div
        v-if="late"
        class="note"
        data-tid="setup-press-late"
      >
        {{ $t('app.muon.stage.press.late') }}
      </div>
    </template>
    <template
      v-if="!watched"
      #main
    >
      <button
        data-tid="setup-press-done"
        @click="$emit('pressed')"
      >
        {{ $t('app.muon.stage.press.done') }}
      </button>
    </template>
  </setup-frame>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import SetupFrame from './SetupFrame.vue'

/** After this long without a press the card says what else to try. */
const LATE_AFTER_MS = 30000

@Component({ components: { SetupFrame } })
export default class SetupPressCard extends Vue {
  @Prop({ type: String, required: true })
  readonly name!: string

  @Prop({ type: Boolean, default: true }) readonly closable!: boolean
  @Prop(String) readonly closeTid?: string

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
