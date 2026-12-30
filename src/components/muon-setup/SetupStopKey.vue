<script lang="ts">
import { notePrintInterrupted } from '@/services/print-start/interrupt'
import { Component, Prop, Vue } from 'vue-property-decorator'
import { sendStop, stopNotSent, stopState, type StopTarget } from '@/services/control/emergency-stop'
import { holdStopKey } from '@/services/muon-setup/stop-key'
import type { SetupClient } from '@/services/muon-setup/client'

/**
 * The set-up shows no stop button. Ctrl+Shift+E still stops the printer that is being set up: this holds what the key
 * presses there, and draws nothing. What became of a press is said by the app's stop notice.
 */
@Component({})
export default class SetupStopKey extends Vue {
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

  private letGo: (() => void) | null = null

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

  /** Every press sends afresh. With no way to this printer, the press says so at once. */
  stop (): unknown {
    const target = this.aim()
    if (target) return sendStop(target)
    // A stop still under way, of another printer too, keeps its notice.
    if (stopState.phase === 'sending' || (stopState.phase === 'failed' && stopState.trying)) notePrintInterrupted()
    else stopNotSent(this.name)
  }

  render (h: (tag?: string) => unknown) {
    return h()
  }
}
</script>
