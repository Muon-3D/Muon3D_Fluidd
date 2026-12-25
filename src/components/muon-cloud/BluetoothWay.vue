<template>
  <div
    v-if="offered"
    class="bluetooth-way"
    data-tid="bluetooth-way"
  >
    <p
      v-if="said"
      class="bluetooth-way__said"
      role="alert"
      data-tid="bluetooth-way-said"
    >
      {{ said }}
    </p>
    <button
      v-if="!why"
      type="button"
      class="cbtn cbtn--primary bluetooth-way__press"
      data-tid="bluetooth-way-connect"
      :disabled="busy"
      @click="press"
    >
      <frame-icon
        name="bluetooth"
        small
      />
      {{ label }}
    </button>
    <p
      v-else
      class="bluetooth-way__why"
      data-tid="bluetooth-way-why"
    >
      <bluetooth-why-text :why="why" />
    </p>
    <small
      v-if="note && !why"
      class="bluetooth-way__why"
      data-tid="bluetooth-way-note"
    >{{ note }}</small>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import BluetoothWhyText from '@/components/printers/BluetoothWhyText.vue'
import { bluetoothWay, connectByBluetooth, keyOf, mayBeKnown, type WantedPrinter } from '@/services/muon-cloud/bluetooth-way'
import { nearbyState } from '@/services/muon-ble/nearby'
import { bluetoothWhy, type BluetoothWhy } from '@/services/muon-ble/unavailable'

/**
 * The secure way to a printer that needs no network, as one button (KAN-13413): a press opens the browser's own list. Where
 * the browser has no Bluetooth, one sentence says what does. Nothing at all for a printer it could not tell from another.
 */
@Component({ components: { BluetoothWhyText } })
export default class BluetoothWay extends Vue {
  @Prop({ type: Object, required: true })
  readonly want!: WantedPrinter

  @Prop({ type: String, default: 'Connect over Bluetooth' })
  readonly label!: string

  /** What speaks for this way, small under the button. */
  @Prop({ type: String, default: '' })
  readonly note!: string

  get offered (): boolean {
    return mayBeKnown(this.want)
  }

  get why (): BluetoothWhy | null {
    return bluetoothWhy(undefined, nearbyState.radio === 'off')
  }

  get busy (): boolean {
    return bluetoothWay.phase !== null || nearbyState.choosing
  }

  get said (): string | null {
    return bluetoothWay.key === keyOf(this.want) ? bluetoothWay.said : null
  }

  /** Straight from the press: the browser opens its list for nothing else. */
  press () {
    // This component goes while the printer is being opened, so the page is asked of the router.
    const router = this.$router
    const at = this.$route?.params?.printer
    const here = () => !router?.currentRoute || router.currentRoute.params?.printer === at
    connectByBluetooth(this.want, here).then(outcome => this.$emit('done', outcome)).catch(() => {})
  }
}
</script>

<style lang="scss" scoped>
.bluetooth-way {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.bluetooth-way__press {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.bluetooth-way__said {
  max-width: 440px;
  margin: 0;
}

.bluetooth-way__why {
  max-width: 440px;
  margin: 0;
  opacity: .75;
}
</style>
