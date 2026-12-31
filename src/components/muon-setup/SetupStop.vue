<template>
  <!--
    A first set-up draws no stop button: this then only holds what Ctrl+Shift+E presses. The button is drawn where the
    printer turns out to be set up already and this page cannot move on to its own page. It is the app's own stop.
  -->
  <div
    v-if="button"
    class="setup-stop"
  >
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
import { notePrintInterrupted } from '@/services/print-start/interrupt'
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import StopOctagon from '@/components/layout/StopOctagon.vue'
import { sendStop, stopNotSent, stopShown, stopState, type StopTarget, type StopWay } from '@/services/control/emergency-stop'
import { holdStopKey } from '@/services/muon-setup/stop-key'
import type { SetupClient } from '@/services/muon-setup/client'

@Component({ components: { StopOctagon } })
export default class SetupStop extends Vue {
  /**
   * The set-up's way to the printer this page is about, and to no other: null while none is known to be that printer's.
   * `lan` is its way on this network beside it, and `printerId` its full id where that is known already.
   */
  @Prop({ type: Object, default: null })
  readonly client!: SetupClient | null

  @Prop({ type: Object, default: null })
  readonly lan!: SetupClient | null

  @Prop({ type: String, default: '' })
  readonly printerId!: string

  @Prop({ type: String, default: '' })
  readonly name!: string

  /** False while the sheet it stands in is closed: the key then is not its. */
  @Prop({ type: Boolean, default: true })
  readonly active!: boolean

  @Prop({ type: Boolean })
  readonly button?: boolean

  /** It stands in a window over a page: see stop-key.ts. */
  @Prop({ type: Boolean })
  readonly overPage?: boolean

  said = ''
  private press = 0
  private target: StopTarget | null = null
  private letGo: (() => void) | null = null

  get progress (): string {
    return `${stopState.phase}:${stopState.trying}`
  }

  mounted () {
    this.letGo = holdStopKey(this)
  }

  beforeDestroy () {
    this.letGo?.()
  }

  /** Every way there is to this printer, as one target of the app's stop. */
  private aim (): StopTarget | null {
    const ways = [this.client, this.lan === this.client ? null : this.lan]
      .map(client => client?.stopTarget(this.name) ?? null)
      .filter((way): way is StopTarget => !!way)
    const known = this.printerId
    if (!ways.length && !known) return null
    const lateId = () => known || ways.map(way => way.lateId?.()).find(id => !!id) || null
    return {
      id: known || ways.map(way => way.id).find(id => !!id) || null,
      apiUrl: ways.map(way => way.apiUrl).find(url => !!url) ?? '',
      name: this.name || 'The printer',
      store: null,
      lateId,
      extra: () => ways.flatMap(way => way.extra?.() ?? [])
    }
  }

  /** For that printer's own page under this window (stop-key.ts). An id proven on the connection goes before one it was heard by. */
  waysTo (id: string): (() => StopWay[]) | null {
    const its = [this.client, this.lan === this.client ? null : this.lan]
      .map(client => client?.stopTarget(this.name) ?? null)
      .filter((way): way is StopTarget => (way?.id || (way && this.printerId) || '').toLowerCase() === id.toLowerCase())
    return its.length ? () => its.flatMap(way => way.extra?.() ?? []) : null
  }

  /** Every press sends afresh. With no way to this printer, the press says so at once. */
  async stop () {
    const press = ++this.press
    const target = this.target = this.aim()
    if (!target) {
      // With the button, the words stand beside it, and a stop still under way, of another printer too, keeps its notice.
      // Without it the notice is the only answer to this press.
      if (this.button && (stopState.phase === 'sending' || (stopState.phase === 'failed' && stopState.trying))) notePrintInterrupted()
      else stopNotSent(this.name)
      this.said = this.$t('app.muon.setup.stop.not_sent').toString()
      return
    }
    this.said = this.$t('app.muon.setup.stop.sending').toString()
    const outcome = await sendStop(target)
    if (press === this.press) this.say(outcome === 'stopped')
  }

  /** The stop goes on after its first word: a later proof, or one taken back, is said here too. */
  @Watch('progress')
  onProgress () {
    if (!this.said || !this.mine()) return
    if (stopState.phase === 'stopped') this.say(true)
    else if (stopState.phase === 'failed') this.say(false)
  }

  private mine (): boolean {
    return !!this.target && stopShown()?.extra === this.target.extra
  }

  private say (stopped: boolean) {
    // Nothing left and nothing more being tried: not sent, which is more than not confirmed.
    const maybe = [this.client, this.lan].some(client => client?.mayHaveStop?.())
    const unsent = !stopped && this.mine() && !stopState.trying && stopState.nothingSent && !maybe
    const key = stopped ? 'stopped' : unsent ? 'not_sent' : 'not_confirmed'
    this.said = this.$t(`app.muon.setup.stop.${key}`, { name: this.name }).toString()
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
