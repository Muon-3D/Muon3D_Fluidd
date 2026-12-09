<template>
  <div
    class="hlist"
    data-tid="home-list"
  >
    <div class="hlist__scroll">
      <table
        v-if="tiles.length"
        class="hlist__table"
      >
        <thead>
          <tr>
            <th scope="col">
              Printer
            </th>
            <th scope="col">
              State
            </th>
            <th scope="col">
              Job
            </th>
            <th scope="col">
              Progress
            </th>
            <th scope="col">
              Time left
            </th>
            <th scope="col">
              Connection
            </th>
            <th scope="col">
              Nozzle · plate
            </th>
            <th scope="col">
              Bench
            </th>
            <th scope="col">
              <span class="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <home-list-row
            v-for="tile in tiles"
            :key="tile.key"
            v-bind="cardPropsFor(tile)"
            :route-actions="actionsFor(tile.entry)"
            @action="$emit('card-action', tile, $event)"
            @route-action="$emit('action', tile.entry, $event)"
          />
        </tbody>
      </table>
    </div>
    <p
      v-if="showSignIn"
      class="hlist__signin"
      data-tid="home-list-sign-in"
    >
      Printers on other networks appear when you sign in ·
      <a
        href="/"
        @click.prevent="$emit('sign-in')"
      >Sign in</a>
    </p>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import HomeListRow from './HomeListRow.vue'
import type { CardAction, DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrinterTile } from '@/services/printers-page/model'

/**
 * The home as a list (storyboard v3, frame 2.10): one table, one row per
 * printer, each saved printer once, offline ones in their own place. No
 * sections: the Bench column says where a printer lives.
 */
@Component({ components: { HomeListRow } })
export default class HomeList extends Vue {
  @Prop({ type: Array, required: true }) readonly tiles!: PrinterTile[]
  @Prop({ type: Function, required: true }) readonly cardPropsFor!: (tile: PrinterTile) => Record<string, unknown> | null
  /** Signed out: say where printers on other networks appear. */
  /** The printer's menu choices (Connect locally, over Muon3D, over Bluetooth), run by the page as they always were. */
  @Prop({ type: Function, default: () => [] }) readonly actionsFor!: (entry: DirectoryEntry) => CardAction[]
  @Prop({ type: Boolean }) readonly showSignIn!: boolean
}
</script>

<style lang="scss" scoped>
  .hlist__scroll { overflow-x: auto; }

  .hlist__table {
    width: 100%;
    border-collapse: collapse;
    text-align: left;

    th {
      padding: 8px 12px;
      color: var(--m3d-text-muted);
      font-size: 12.5px;
      font-weight: 500;
      white-space: nowrap;
    }
  }

  .hlist__signin {
    margin: 18px 0 0;
    color: var(--m3d-text-muted);
    font-size: 13px;
    text-align: center;

    a { color: var(--m3d-accent); }
  }

  // Phone: the columns that don't fit go; name, state and what it is doing stay, with no sideways scroll.
  @media (max-width: 699px) {
    .hlist__table :deep(th:nth-child(n+4)),
    .hlist__table :deep(td:nth-child(n+4):not(:last-child)) { display: none; }
  }
</style>
