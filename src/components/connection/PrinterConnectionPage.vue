<template>
  <section
    class="connection-page"
    data-tid="connection-page"
  >
    <p
      class="connection-page__crumbs"
      data-tid="connection-crumbs"
    >
      <router-link :to="settingsTo">
        Settings
      </router-link>
      ›
      <router-link to="/">
        Printers
      </router-link>
      › {{ name }} ›
    </p>
    <h1 class="connection-page__title">
      Connection
    </h1>
    <div class="connection-page__card">
      <h2 class="connection-page__head">
        How {{ product }} reaches {{ name }}
      </h2>
      <p class="connection-page__note">
        Pick how {{ product }} connects. Connect tries one way now without changing your pick.
      </p>
      <connection-submenu
        v-if="facts"
        :name="name"
        :facts="facts"
        :shared-by="sharedBy"
        variant="page"
        @action="$emit('action', $event)"
        @prefer="$emit('prefer', $event)"
      />
      <p
        v-else
        class="connection-page__wait"
        data-tid="connection-page-wait"
      >
        The ways in show here once {{ name }} has been reached.
      </p>
    </div>
  </section>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import ConnectionSubmenu from './ConnectionSubmenu.vue'
import type { ConnectionRowsInput } from './connection-rows'
import { PRODUCT_FULL } from '@/services/suite/product-name'

/**
 * Settings › Printers › Workshop M1 › Connection (2.16j to 2.16l): the same
 * rows as the card menu, in a page. Facts in as a prop, events out.
 */
@Component({ components: { ConnectionSubmenu } })
export default class PrinterConnectionPage extends Vue {
  readonly product = PRODUCT_FULL

  @Prop({ type: String, required: true }) readonly name!: string
  @Prop({ type: Object, default: null }) readonly facts!: ConnectionRowsInput | null
  @Prop({ type: String, default: undefined }) readonly sharedBy?: string
  /** Where Settings and Printers in the crumbs go. */
  @Prop({ type: [String, Object], default: '/' }) readonly settingsTo!: string | Record<string, unknown>
}
</script>

<style lang="scss" scoped>
.connection-page {
  max-width: 480px;
  padding: 16px;
  color: var(--m3d-text);

  &__crumbs {
    margin: 0 0 2px;
    color: var(--m3d-text-muted);
    font-size: 13px;

    a {
      color: inherit;
      text-decoration: none;

      &:hover {
        text-decoration: underline;
      }
    }
  }

  &__title {
    margin: 0 0 12px;
    font-size: 20px;
    font-weight: 700;
  }

  &__card {
    padding: 14px 16px 8px;
    border-radius: var(--m3d-radius-md);
    background: var(--m3d-surface);
  }

  &__head {
    margin: 0;
    font-size: 15px;
    font-weight: 700;
  }

  &__note {
    margin: 2px 0 10px;
    color: var(--m3d-text-muted);
    font-size: 12.5px;
    line-height: 1.4;
  }

  &__wait {
    padding: 8px 0 12px;
    color: var(--m3d-text-muted);
    font-size: 12.5px;
  }
}
</style>
