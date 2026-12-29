<template>
  <!-- The emergency stop, there at every moment of set-up: one press, nothing asked. It is the app's own stop. -->
  <div class="setup-stop">
    <button
      type="button"
      class="setup-stop__btn"
      :aria-label="$t('app.muon.setup.stop.label', { name }).toString()"
      data-tid="setup-estop"
      @click="stop"
    >
      <stop-octagon />
      <span>{{ $t('app.muon.setup.stop.button') }}</span>
    </button>
    <span
      class="setup-stop__said"
      role="status"
      aria-live="assertive"
      data-tid="setup-estop-said"
    >{{ said }}</span>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import StopOctagon from '@/components/layout/StopOctagon.vue'
import { sendStop, stopNotSent, stopShown, stopState, type StopTarget } from '@/services/control/emergency-stop'
import type { SetupClient } from '@/services/muon-setup/client'

@Component({ components: { StopOctagon } })
export default class SetupStop extends Vue {
  /** Null while there is no way to the printer yet: the press then says so. */
  @Prop({ type: Object, default: null })
  readonly client!: SetupClient | null

  @Prop({ type: String, default: '' })
  readonly name!: string

  said = ''
  private press = 0
  private target: StopTarget | null = null

  get phase (): string {
    return stopState.phase
  }

  /** Every press sends afresh, over every way there is. With no printer to send to, the press says so. */
  async stop () {
    const press = ++this.press
    this.said = this.$t('app.muon.setup.stop.sending').toString()
    const target = this.target = this.client?.stopTarget(this.name) ?? null
    if (!target) stopNotSent(this.name)
    const outcome = target ? await sendStop(target) : 'failed'
    if (press === this.press) this.say(outcome === 'stopped')
  }

  /** The stop goes on after its first word: a later proof, or one taken back, is said here too. */
  @Watch('phase')
  onPhase (phase: string) {
    if (!this.said || !this.target || stopShown()?.extra !== this.target.extra) return
    if (phase === 'stopped') this.say(true)
    else if (phase === 'failed' && !stopState.trying) this.say(false)
  }

  private say (stopped: boolean) {
    this.said = this.$t(stopped ? 'app.muon.setup.stop.stopped' : 'app.muon.setup.stop.not_confirmed', { name: this.name }).toString()
  }
}
</script>

<style lang="scss" scoped>
.setup-stop {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;

  &__btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 10px;
    border-radius: var(--m3d-radius-md);
    color: var(--m3d-text);
    font-size: var(--m3d-text-sm);
    font-weight: var(--m3d-weight-medium);

    ::v-deep .stop-octagon { width: 24px; height: 24px; }
  }

  &__said { font-size: var(--m3d-text-sm); color: var(--m3d-text); }
}
</style>
