<template>
  <ol class="hotspot">
    <li v-if="!staged">
      {{ $t(phone ? 'app.muon.setup.own_wifi.phone' : 'app.muon.setup.own_wifi.settings') }}
    </li>
    <li data-tid="setup-own-wifi-name">
      {{ joinLine }}
      <span
        v-if="!staged"
        class="hotspot__password"
      >{{ $t('app.muon.setup.own_wifi.password') }}</span>
    </li>
    <li>
      {{ staged ? $t('app.muon.stage.own_wifi.open_at') : $t('app.muon.setup.own_wifi.opens') }}
      <a
        href="http://10.42.0.1/setup"
        target="_blank"
        rel="noopener noreferrer"
        data-tid="setup-own-wifi-open"
      >{{ address }}</a>
      <button
        type="button"
        @click="copy"
      >
        {{ $t('app.muon.setup.own_wifi.copy') }}
      </button>
      <span role="status">{{ feedback }}</span>
    </li>
  </ol>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { thisDevice } from '@/services/muon-setup/device'
import { OWN_HOTSPOT } from '@/services/muon-cloud/private-address'

@Component({})
export default class HotspotSteps extends Vue {
  @Prop({ type: String, default: '' })
  readonly hint!: string

  @Prop({ type: String, default: '' })
  readonly ssid!: string

  @Prop(Boolean) readonly staged!: boolean

  address = OWN_HOTSPOT
  phone = ['iphone', 'android'].includes(thisDevice())
  feedback = ''

  get joinLine () {
    const whole = /^(?:muon-)?([a-z]{3,22}-[0-9a-f]{4})$/i.exec(this.hint)?.[1]
    const end = /([0-9a-f]{4})$/i.exec(this.hint)?.[1]?.toLowerCase()
    const said = /^Muon-[a-z0-9-]{1,22}-[0-9a-f]{4}$/i.test(this.ssid) && (!end || this.ssid.toLowerCase().endsWith(end))
    if (said || whole) {
      return this.$t(this.staged ? 'app.muon.stage.own_wifi.join' : 'app.muon.setup.own_wifi.join', {
        ssid: said ? this.ssid : `Muon-${whole?.toLowerCase()}`
      })
    }
    if (end) return this.$t(this.staged ? 'app.muon.stage.own_wifi.join_like' : 'app.muon.setup.own_wifi.join_like', { end })
    return this.$t(this.staged ? 'app.muon.stage.own_wifi.join_any' : 'app.muon.setup.own_wifi.join_any')
  }

  async copy () {
    try {
      await navigator.clipboard.writeText(this.address)
      this.feedback = this.$t('app.muon.setup.own_wifi.copied').toString()
    } catch {
      this.feedback = this.$t('app.muon.setup.own_wifi.manual').toString()
    }
  }
}
</script>

<style scoped>
.hotspot { margin: 0; padding-inline-start: 1.5em; line-height: 1.5; overflow-wrap: anywhere; }
.hotspot li + li { margin-top: 0.9em; }
.hotspot li::marker { color: var(--accent, currentColor); font-weight: 600; }
.hotspot__password { display: block; color: var(--muted, inherit); }
.hotspot a, .hotspot button { color: var(--accent, inherit); font-weight: 600; }
.hotspot button { min-height: 44px; padding: 0 0.75em; text-decoration: underline; }
.hotspot :focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
</style>
