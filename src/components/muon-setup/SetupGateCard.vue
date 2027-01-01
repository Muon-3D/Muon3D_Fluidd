<template>
  <!-- The printer has not let this page set it up: who is asked, for how long, and what to do then. A state, not an error. -->
  <setup-frame
    :closable="closable"
    :tid="`setup-gate-${kind}`"
    view="code"
    :screen="kind"
    :display="kind === 'ask' ? 'gate' : 'idle'"
    :step="1"
    :close-tid="closeTid"
    @close="$emit('close')"
  >
    <template #title>
      {{ $t(`app.muon.stage.gate.${kind}.title`, { name }) }}
    </template>
    <template #sub>
      {{ body || $t(`app.muon.stage.gate.${kind}.body`, { name }) }}
    </template>
    <template #body>
      <div>
        <div
          v-if="waiting"
          class="note"
          role="status"
          data-tid="setup-gate-waiting"
        >
          {{ kind === 'ask' && left > 0 ? $t('app.muon.stage.gate.ask.left', { n: left }) : $t('app.muon.setup.gate.waiting') }}
        </div>
        <div class="note">
          {{ $t('app.muon.setup.gate.dark', { name }) }}
        </div>
      </div>
    </template>
    <template
      v-if="!waiting"
      #main
    >
      <button
        :disabled="busy || left > 0"
        data-tid="setup-gate-again"
        @click="$emit('again')"
      >
        {{ left > 0 ? $t('app.muon.setup.gate.again_in', { n: left }) : $t('app.muon.stage.gate.again') }}
      </button>
    </template>
    <template
      v-if="$slots.footer"
      #quiet
    >
      <slot name="footer" />
    </template>
  </setup-frame>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { SetupGate } from '@/services/muon-setup/state'
import SetupFrame from './SetupFrame.vue'
@Component({ components: { SetupFrame } })
export default class SetupGateCard extends Vue {
  @Prop({ type: Object, required: true })
  readonly gate!: SetupGate

  @Prop({ type: String, required: true })
  readonly name!: string

  /** In place of the kind's own line, where the page around it has other words. */
  @Prop({ type: String, default: '' })
  readonly body!: string

  @Prop({ type: Boolean })
  readonly busy!: boolean

  @Prop({ type: Boolean, default: true }) readonly closable!: boolean
  @Prop(String) readonly closeTid?: string

  get waiting () { return this.kind === 'ask' || this.kind === 'wait' }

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
