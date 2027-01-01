<template>
  <!-- The way that always works: the printer's own Wi-Fi, where its set-up opens by itself. -->
  <div
    class="own-wifi"
    role="group"
    :aria-label="charactersOnly ? undefined : name"
    data-tid="setup-own-wifi"
  >
    <hotspot-steps
      staged
      :hint="charactersOnly ? end : hint"
      :ssid="charactersOnly ? '' : ssid"
    />
    <div class="note">
      {{ $t('app.muon.stage.own_wifi.stay') }}
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { setupState } from '@/services/muon-setup/state'
import HotspotSteps from './HotspotSteps.vue'

@Component({ components: { HotspotSteps } })
export default class SetupOwnWifi extends Vue {
  @Prop({ type: String, required: true })
  readonly name!: string

  /** The advertised name or suffix, before the printer gives its network name. */
  @Prop({ type: String, default: '' })
  readonly hint!: string

  /** Until the characters on both screens were compared, the network is told by its last four characters alone. */
  @Prop({ type: Boolean })
  readonly charactersOnly!: boolean

  get end () {
    return /[0-9a-f]{4}$/i.exec(this.hint)?.[0] ?? ''
  }

  get ssid () {
    return setupState.state?.hotspot?.ssid ?? ''
  }
}
</script>

<style scoped>
.own-wifi { margin-top: 22px; text-align: left; }
.own-wifi .note { padding-inline-start: 1.5rem; }
</style>
