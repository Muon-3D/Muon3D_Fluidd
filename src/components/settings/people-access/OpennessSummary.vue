<template>
  <div
    v-if="summary"
    class="pa-open"
    data-tid="pa-openness"
  >
    <b data-tid="pa-openness-headline">{{ summary.headline }}</b>
    <dl>
      <template v-for="line in summary.lines">
        <dt :key="`t-${line.id}`">
          {{ line.label }}
        </dt>
        <dd
          :key="`d-${line.id}`"
          :data-tid="`pa-openness-${line.id}`"
        >
          {{ line.text }}
        </dd>
      </template>
    </dl>
    <p
      class="pa-open__hint"
      data-tid="pa-openness-hint"
    >
      Open by default; locking down is optional.
      <router-link
        v-if="owner"
        :to="securityTo"
        data-tid="pa-openness-security"
      >
        Change in Security
      </router-link>
    </p>
  </div>
</template>

<script lang="ts">
import { settingsPrinter } from '@/services/settings/printer'
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import type { AccessState } from '@/services/muon-access/api'
import { parsePermissions, permissionsPath } from '@/services/permissions/api'
import { currentPreset, type PresetState } from '@/services/permissions/presets'
import { opennessOf, type Openness } from '@/services/people-access/openness'
import { scopedPath } from '@/router/printerPagePaths'
import { activeSlug } from '@/services/printer-pages'

/**
 * A read-only line of plain words under "Who can get in": entry, the
 * Open/Protected/Locked-down preset and the access levels, in one place. It
 * reads the printer's permission list itself and says nothing about the
 * preset when that read fails (never a guess).
 */
@Component
export default class OpennessSummary extends Vue {
  @Prop({ type: Object, required: true }) readonly state!: AccessState
  @Prop({ type: Boolean, default: false }) readonly managed!: boolean

  /** Only the owner is offered the Security tab's controls (Open, Protected, Locked-down). */
  @Prop({ type: Boolean, default: false }) readonly owner!: boolean

  get securityTo () {
    return { path: scopedPath('/settings', activeSlug()), hash: '#security' }
  }

  preset: PresetState | null = null
  token = 0

  get summary (): Openness | null {
    return opennessOf(this.state.entry, this.preset, this.state.levelsPreset)
  }

  mounted () {
    this.load()
  }

  /** A reconnect or a change made elsewhere (the phone, the panel) reads again: the parent's render key moves with them. */
  @Prop({ type: [Number, String], default: 0 }) readonly refreshKey!: number | string

  @Watch('managed')
  @Watch('refreshKey')
  @Watch('state.entry')
  @Watch('state.levelsPreset')
  async load () {
    const { current } = settingsPrinter(this.$store)
    const token = ++this.token
    try {
      const r = await this.$httpClient.get(permissionsPath(this.managed), { validateStatus: () => true })
      const list = r.status >= 200 && r.status < 300 ? parsePermissions(r.data) : null
      if (current() && token === this.token) this.preset = list ? currentPreset(list.knobs) : null
    } catch {
      if (current() && token === this.token) this.preset = null
    }
  }
}
</script>

<style lang="scss" scoped>
  .pa-open__hint {
    margin: 8px 0 0;
    color: var(--m3d-text-muted);
    font-size: 13px;

    a {
      margin-left: 6px;
      color: var(--m3d-accent, #3b82f6);
    }
  }

  .pa-open {
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    font-size: 14px;

    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 4px 12px;
      margin: 8px 0 0;
    }

    dt {
      color: var(--m3d-text-muted);
    }

    dd {
      margin: 0;
    }
  }
</style>
