<template>
  <div
    class="connection-submenu"
    :class="[`connection-submenu--${variant}`, { 'v-menu__content': variant === 'menu' }]"
    role="group"
    :aria-label="`Connection, ${name}`"
    data-tid="connection-submenu"
  >
    <h3
      v-if="variant === 'menu'"
      class="connection-submenu__title"
    >
      Connection · {{ name }}
    </h3>
    <lost-connection-banner
      v-if="model.lost"
      v-bind="model.lost"
      class="connection-submenu__lost"
    />
    <div
      role="radiogroup"
      class="connection-submenu__rows"
      :aria-label="`How ${product} reaches this printer`"
    >
      <connection-row
        :auto-row="model.auto"
        :variant="variant"
        @prefer="$emit('prefer', $event)"
      />
      <connection-row
        v-for="row in model.routes"
        :key="row.route"
        :route="row"
        :variant="variant"
        @action="$emit('action', $event)"
        @prefer="$emit('prefer', $event)"
      />
    </div>
    <p class="connection-submenu__radio">
      To turn off Bluetooth after setup, open System › Bluetooth on the printer and switch it off.
      Phones will no longer find it over Bluetooth.
    </p>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import ConnectionRow from './ConnectionRow.vue'
import LostConnectionBanner from './LostConnectionBanner.vue'
import { connectionModel, type ConnectionModel, type ConnectionRowsInput } from './connection-rows'
import { PRODUCT_FULL } from '@/services/suite/product-name'

/**
 * Card ⋯ › Connection (2.16, 2.16a to 2.16h): Auto, then a row per way in, each
 * with a badge, a line, an action and a Prefer circle. Also the body of the
 * per-printer Connection page (variant "page", 2.16j).
 *
 * Takes the facts as a prop and emits what the person pressed:
 * - `action` { route, kind }: kind is connect (this once), sign-in, link or pair;
 * - `prefer` mode: 'auto', 'lan', 'cloud' or 'ble'.
 */
@Component({ components: { ConnectionRow, LostConnectionBanner } })
export default class ConnectionSubmenu extends Vue {
  readonly product = PRODUCT_FULL

  @Prop({ type: String, required: true }) readonly name!: string
  @Prop({ type: Object, required: true }) readonly facts!: ConnectionRowsInput
  @Prop({ type: String, default: 'menu' }) readonly variant!: 'menu' | 'page'
  @Prop({ type: String, default: undefined }) readonly sharedBy?: string

  get model (): ConnectionModel {
    return connectionModel(this.facts, { variant: this.variant, sharedBy: this.sharedBy })
  }
}
</script>

<style lang="scss" scoped>
.connection-submenu {
  display: block;
  box-sizing: border-box;
  padding: 6px;

  &--menu {
    position: static;
    width: 424px;
    max-width: 100%;
    overflow: visible;
  }

  &__title {
    padding: 6px 10px 4px;
    color: var(--m3d-text-muted);
    font-size: 12.5px;
    font-weight: 600;
  }

  &__radio {
    margin: 4px 10px 6px;
    color: var(--m3d-text-muted);
    font-size: 12.5px;
  }

  &__lost {
    margin: 2px 0 4px;
  }

  &--page {
    padding: 0;

    .connection-submenu__rows > * + * {
      border-top: 1px solid var(--m3d-border);
      border-radius: 0;
    }
  }
}
</style>
