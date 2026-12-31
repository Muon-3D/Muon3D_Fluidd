<template>
  <!-- The way that always works: the printer's own Wi-Fi, where its set-up opens by itself. -->
  <setup-step-card
    :flat="flat"
    :title="$t('app.muon.setup.own_wifi.title', { name }).toString()"
    :sub="$t('app.muon.setup.own_wifi.sub').toString()"
    data-tid="setup-own-wifi"
  >
    <hotspot-steps
      :hint="charactersOnly ? end : hint"
      :ssid="charactersOnly ? '' : ssid"
    />
    <p class="setup-own-wifi__note">
      {{ $t('app.muon.setup.own_wifi.stay') }}
    </p>
  </setup-step-card>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { setupState } from '@/services/muon-setup/state'
import HotspotSteps from './HotspotSteps.vue'
import SetupStepCard from './SetupStepCard.vue'

@Component({ components: { SetupStepCard, HotspotSteps } })
export default class SetupOwnWifi extends Vue {
  @Prop({ type: String, required: true })
  readonly name!: string

  /** What is known of its name when it has not said the network itself: `walnut-8987`, `muon-m1-mal8a7f`, or `8a7f`. */
  @Prop({ type: String, default: '' })
  readonly hint!: string

  @Prop({ type: Boolean })
  readonly flat!: boolean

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
.setup-own-wifi__note { margin: 0; font-size: var(--m3d-text-sm); color: var(--m3d-text-muted); }
</style>
