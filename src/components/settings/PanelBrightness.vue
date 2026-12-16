<template>
  <div class="gs__row">
    <div class="gs__grow">
      <label
        class="gs__t"
        for="panel-level"
      >Panel brightness</label>
      <div
        class="gs__s"
        role="status"
      >
        {{ note }}
      </div>
    </div>
    <template v-if="saved !== null">
      <input
        id="panel-level"
        v-model.number="level"
        type="range"
        :min="floor"
        max="100"
        :aria-valuetext="level + '%'"
        :disabled="busy"
        @input="note = ''"
      >
      <output for="panel-level">{{ level }}%</output>
      <button
        class="cbtn cbtn--sm"
        type="button"
        :disabled="busy || saved === level"
        aria-label="Save panel brightness"
        @click="update(true)"
      >
        {{ busy ? 'Saving…' : 'Save' }}
      </button>
    </template>
    <button
      v-else-if="!busy"
      class="cbtn cbtn--sm"
      type="button"
      @click="update(false)"
    >
      Retry
    </button>
  </div>
</template>

<script lang="ts">
import { settingsPrinter } from '@/services/settings/printer'
import { Component, Vue, Watch } from 'vue-property-decorator'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'

@Component
export default class PanelBrightness extends Vue {
  level = 0
  saved: number | null = null
  floor = 25
  busy = false
  note = ''
  private seq = 0

  get printer () {
    return settingsPrinter(this.$store)
  }

  @Watch('printer', { immediate: true })
  load () {
    this.saved = null
    this.update(false)
  }

  beforeDestroy () {
    this.seq++
  }

  async update (write: boolean) {
    if (write && (this.busy || this.saved === null || this.level === this.saved)) return
    const seq = ++this.seq
    const { current } = this.printer
    const managed = isManagedApiUrl(this.$store.state.config.apiUrl)
    const path = (managed ? '/muon-link/network' : '/server/aux') + '/display/brightness'
    this.busy = true
    this.note = write ? '' : 'Reading brightness…'
    try {
      const r = write
        ? await this.$httpClient.post(path, { brightness: this.level })
        : await this.$httpClient.get(path)
      if (!current() || seq !== this.seq) return
      const data = r.data?.result ?? r.data
      const floor = data?.floor_pct ?? 25
      if (!Number.isInteger(floor) || floor < 1 || floor > 100 || !Number.isInteger(data?.brightness) || data.brightness < floor || data.brightness > 100) throw new Error()
      this.floor = floor
      this.saved = this.level = data.brightness
      this.note = write ? `Saved at ${this.level}%.` : 'Sets the brightness when the screen is awake.'
    } catch (e: any) {
      if (!current() || seq !== this.seq) return
      this.note = e.response?.status === 403
        ? 'Use the printer panel or connect as its owner through Muon3D.'
        : write ? 'Could not save brightness. Try again.' : 'Panel brightness unavailable.'
    } finally {
      if (current() && seq === this.seq) this.busy = false
    }
  }
}
</script>

<style scoped>
input {
  min-width: 70px;
  width: 28%;
  accent-color: var(--m3d-accent);
}
</style>
