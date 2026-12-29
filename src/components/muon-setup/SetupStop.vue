<template>
  <!-- The emergency stop, there at every moment of set-up: one press, nothing asked, on the way this page has. -->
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
import { Component, Prop, Vue } from 'vue-property-decorator'
import StopOctagon from '@/components/layout/StopOctagon.vue'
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

  /** Every press sends, also while an earlier one still waits for its answer. */
  async stop () {
    const press = ++this.press
    this.said = this.$t('app.muon.setup.stop.sending').toString()
    const stopped = this.client ? await this.client.stopPrinter() : false
    if (press !== this.press) return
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
