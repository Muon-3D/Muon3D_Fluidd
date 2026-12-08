<template>
  <tile-shell
    tile="filament"
    title="Filament"
    :class="['ft', `ft--${size}`]"
  >
    <filament-section
      ref="section"
      :compact="size === 'S'"
      tid-prefix="overview-"
    />
    <button
      v-if="spoolmanAvailable && size !== 'S'"
      type="button"
      class="ft__spool"
      data-tid="filament-spoolman"
      @click="pickSpool"
    >
      Pick a Spoolman spool
    </button>
    <p
      v-if="size === 'L'"
      class="ot__sub ft__note"
    >
      {{ changeMacro ? 'Change filament is guided: it heats the nozzle, tells you when to pull and push, then purges.' : 'Load and unload heat the nozzle for you first.' }}
    </p>
  </tile-shell>
</template>

<script lang="ts">
import { Component, Mixins } from 'vue-property-decorator'
import OverviewMixin from '@/mixins/overview'
import FilamentActionsMixin from '@/mixins/filament-actions'
import TileShell from './TileShell.vue'
import FilamentSection from '@/components/control/FilamentSection.vue'

/**
 * What is loaded, and the buttons to change it: Control's filament section
 * (FilamentSection), the same component (Jack, 6 Nov 2026: "the same
 * component, in parity"), without Extrude by hand. A press on the ring or
 * its name opens the material panel
 * (MaterialPicker) directly. There is no amount and no percentage: the
 * printer does not track them.
 */
@Component({ components: { TileShell, FilamentSection } })
export default class FilamentTile extends Mixins(OverviewMixin, FilamentActionsMixin) {
  get spoolmanAvailable (): boolean { return !!this.$store.getters['spoolman/getAvailable'] }

  pickSpool () { this.$store.commit('spoolman/setDialogState', { show: true }) }

  openPanel () {
    (this.$refs.section as FilamentSection | undefined)?.openPanel()
  }
}
</script>

<style lang="scss">
.ft__note { margin-top: 8px; }
.ft__spool { align-self: flex-start; padding: 0; border: 0; background: none; color: var(--m3d-accent); font: inherit; font-size: 13px; cursor: pointer; }
</style>
