<template>
  <!-- The way that always works: the printer's own Wi-Fi, where its set-up opens by itself. -->
  <setup-step-card
    :flat="flat"
    :title="$t('app.muon.setup.own_wifi.title', { name }).toString()"
    :sub="$t('app.muon.setup.own_wifi.sub').toString()"
    data-tid="setup-own-wifi"
  >
    <ol class="setup-own-wifi__steps">
      <li data-tid="setup-own-wifi-name">
        {{ joinLine }}
      </li>
      <li>
        {{ $t('app.muon.setup.own_wifi.opens') }}
        <a
          href="http://10.42.0.1/setup"
          target="_blank"
          rel="noopener"
          data-tid="setup-own-wifi-open"
        >http://10.42.0.1/setup</a>.
      </li>
    </ol>
    <p class="setup-own-wifi__note">
      {{ $t('app.muon.setup.own_wifi.stay') }}
    </p>
  </setup-step-card>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { setupState } from '@/services/muon-setup/state'
import SetupStepCard from './SetupStepCard.vue'

@Component({ components: { SetupStepCard } })
export default class SetupOwnWifi extends Vue {
  @Prop({ type: String, required: true })
  readonly name!: string

  /** What is known of its name when it has not said the network itself: `walnut-8987`, `muon-m1-mal8a7f`, or `8a7f`. */
  @Prop({ type: String, default: '' })
  readonly hint!: string

  @Prop({ type: Boolean })
  readonly flat!: boolean

  /** The radio cuts a long name, so until the printer itself was heard only the end of its network's name may be known. */
  get joinLine (): string {
    const said = setupState.state?.hotspot?.ssid
    const whole = /^(?:muon-)?([a-z]{3,}-[0-9a-f]{4})$/i.exec(this.hint)?.[1]
    if (said || whole) return this.$t('app.muon.setup.own_wifi.join', { ssid: said || `Muon-${whole}` }).toString()
    const end = /([0-9a-f]{4})$/i.exec(this.hint)?.[1]?.toLowerCase()
    return this.$t(end ? 'app.muon.setup.own_wifi.join_like' : 'app.muon.setup.own_wifi.join_any', { end }).toString()
  }
}
</script>

<style lang="scss" scoped>
.setup-own-wifi {
  &__steps {
    margin: 0 0 12px;
    padding-left: 20px;
    font-size: var(--m3d-text-sm);
    color: var(--m3d-text);

    li { margin-bottom: 4px; }
  }

  &__note { margin: 0; font-size: var(--m3d-text-sm); color: var(--m3d-text-muted); }
}
</style>
