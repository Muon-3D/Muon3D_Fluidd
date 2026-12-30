<template>
  <!-- The printer has not let this page set it up: who is asked, for how long, and what to do then. A state, not an error. -->
  <setup-step-card
    :flat="flat"
    :eyebrow="eyebrow"
    :title="$t(`app.muon.setup.gate.${kind}.title`, { name }).toString()"
    :data-tid="`setup-gate-${kind}`"
  >
    <setup-screen-picture
      v-if="kind === 'ask'"
      :label="$t('app.muon.setup.gate.ask.picture').toString()"
      :lines="[$t('app.muon.setup.gate.ask.on_screen_no').toString(), $t('app.muon.setup.gate.ask.on_screen_yes').toString()]"
    />
    <p class="setup-gate__text">
      {{ body || $t(`app.muon.setup.gate.${kind}.body`, { name }) }}
    </p>
    <p
      v-if="kind === 'ask' || kind === 'wait'"
      class="setup-gate__muted"
      role="status"
      data-tid="setup-gate-waiting"
    >
      <v-progress-circular
        indeterminate
        size="14"
        width="2"
      />
      {{ kind === 'ask' && left > 0 ? $t('app.muon.setup.gate.ask.left', { n: left }) : $t('app.muon.setup.gate.waiting') }}
    </p>
    <p class="setup-gate__muted">
      {{ $t('app.muon.setup.gate.dark', { name }) }}
    </p>
    <template #footer>
      <slot name="footer" />
      <app-btn
        v-if="kind !== 'ask' && kind !== 'wait'"
        color="primary"
        :loading="busy"
        :disabled="left > 0"
        data-tid="setup-gate-again"
        @click="$emit('again')"
      >
        {{ left > 0 ? $t('app.muon.setup.gate.again_in', { n: left }) : $t('app.muon.setup.gate.again') }}
      </app-btn>
    </template>
  </setup-step-card>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { SetupGate } from '@/services/muon-setup/state'
import SetupStepCard from './SetupStepCard.vue'
import SetupScreenPicture from './SetupScreenPicture.vue'

@Component({ components: { SetupStepCard, SetupScreenPicture } })
export default class SetupGateCard extends Vue {
  @Prop({ type: Object, required: true })
  readonly gate!: SetupGate

  @Prop({ type: String, required: true })
  readonly name!: string

  /** In place of the kind's own line, where the page around it has other words. */
  @Prop({ type: String, default: '' })
  readonly body!: string

  @Prop({ type: String, default: '' })
  readonly eyebrow!: string

  @Prop({ type: Boolean })
  readonly flat!: boolean

  @Prop({ type: Boolean })
  readonly busy!: boolean

  now = Date.now()
  private ticker: ReturnType<typeof setInterval> | null = null

  get kind (): SetupGate['kind'] {
    return this.gate.kind
  }

  /** Seconds until the question is over, or until it may be asked again. */
  get left (): number {
    return this.gate.until === null ? 0 : Math.max(0, Math.ceil((this.gate.until - this.now) / 1000))
  }

  created () {
    this.ticker = setInterval(() => { this.now = Date.now() }, 1000)
  }

  beforeDestroy () {
    if (this.ticker !== null) clearInterval(this.ticker)
  }
}
</script>

<style lang="scss" scoped>
.setup-gate__text { margin: 0 0 12px; color: var(--m3d-text); }
.setup-gate__muted { margin: 0 0 8px; color: var(--m3d-text-muted); font-size: var(--m3d-text-sm); }
</style>
