<template>
  <div
    class="wifi"
    data-tid="wifi-search"
    :data-phase="phase"
  >
    <v-progress-circular
      v-if="searching"
      indeterminate
      size="16"
      width="2"
    />
    <frame-icon
      v-else
      name="wifi"
      small
    />
    <div
      class="wifi__text"
      role="status"
    >
      <span
        class="wifi__title"
        data-tid="wifi-search-title"
      ><template v-for="(part, i) in unbroken(words.title)"><span
        v-if="part === 'Wi-Fi'"
        :key="i"
        class="wifi__word"
      >Wi-Fi</span><template v-else>{{ part }}</template></template></span>
      <span
        v-if="words.detail"
        class="wifi__detail"
        data-tid="wifi-search-detail"
      ><template v-for="(part, i) in unbroken(words.detail)"><span
        v-if="part === 'Wi-Fi'"
        :key="i"
        class="wifi__word"
      >Wi-Fi</span><template v-else>{{ part }}</template></template></span>
      <v-progress-linear
        v-if="searching"
        :value="progress"
        height="3"
        rounded
        class="wifi__bar"
      />
    </div>
    <button
      v-if="supported"
      type="button"
      class="btn btn--sm"
      data-tid="wifi-search-button"
      :aria-disabled="searching ? 'true' : 'false'"
      @click="search"
    >
      Search this Wi-Fi
    </button>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { readWifiAccess, searchWifi, wifiSearchState, wifiSearchSupported } from '@/services/muon-cloud/wifi-search'
import { wifiSearchWords } from './wifi-search-words'

/** The hosted page's one control for finding printers on this Wi-Fi (KAN-12770): the button, and how it went. */
@Component
export default class WifiSearch extends Vue {
  @Prop({ type: Boolean })
  readonly bluetooth?: boolean

  readonly supported = wifiSearchSupported()

  get phase () { return this.supported ? wifiSearchState.phase : 'unsupported' }
  get searching () { return this.phase === 'searching' }
  get progress () { return wifiSearchState.progress * 100 }

  get words () {
    return wifiSearchWords({
      phase: this.phase,
      asking: wifiSearchState.asking,
      permission: wifiSearchState.permission,
      found: wifiSearchState.found,
      partial: wifiSearchState.partial,
      bluetooth: !!this.bluetooth,
      site: window.location.host
    })
  }

  created () {
    if (this.supported) readWifiAccess().catch(() => {})
  }

  /** The text in parts, so that "Wi-Fi" is never broken across two lines. */
  unbroken (text: string): string[] {
    return text.split(/(Wi-Fi)/).filter(Boolean)
  }

  search () {
    searchWifi().catch(() => {})
    this.$emit('search')
  }
}
</script>

<style lang="scss" scoped>
  .wifi {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
    text-align: left;
  }

  .wifi__text {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .wifi__title {
    color: var(--m3d-text);
    font-size: 14px;
  }

  .wifi__detail { font-size: 13px; }

  .wifi__word,
  .wifi .btn { white-space: nowrap; }

  .wifi__bar { margin-top: 4px; }
</style>
