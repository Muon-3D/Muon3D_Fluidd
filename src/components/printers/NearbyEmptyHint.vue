<template>
  <p
    v-if="show"
    class="nearby-hint"
    data-tid="nearby-empty"
  >
    <template v-if="signedIn">
      No other printers found on this network right now.
    </template>
    <template v-else>
      No printers found on this network right now.
      <button
        type="button"
        class="nearby-hint__link"
        data-tid="nearby-sign-in"
        @click="$emit('sign-in')"
      >
        Sign in
      </button>
      to see your printers, or open a printer by the address on its screen:
      <button
        type="button"
        class="nearby-hint__link"
        data-tid="nearby-add"
        @click="$emit('address')"
      >
        Add printer
      </button>
    </template>
  </p>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'

/**
 * One quiet line for the hosted page (KAN-9478). An https page cannot scan the LAN, so the service's nearby list is
 * the only way to find an unsaved printer. When that list was read and came back empty, say so and, signed out,
 * point at the two ways forward. Never on the printer's own http page, never before the list is read.
 */
@Component
export default class NearbyEmptyHint extends Vue {
  /** The page was served over https (the hosted site). */
  @Prop({ type: Boolean })
  readonly secure?: boolean

  /** The service's nearby list has been read. */
  @Prop({ type: Boolean })
  readonly checked?: boolean

  /** How many printers it returned. */
  @Prop({ type: Number, default: 0 })
  readonly count!: number

  @Prop({ type: Boolean })
  readonly signedIn?: boolean

  get show (): boolean {
    return !!this.secure && !!this.checked && this.count === 0
  }
}
</script>

<style lang="scss" scoped>
  .nearby-hint {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .nearby-hint__link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--m3d-accent);
    font: inherit;
    cursor: pointer;
    text-decoration: underline;
  }
</style>
