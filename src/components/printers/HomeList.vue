<template>
  <div
    class="hlist printers__grid--row"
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
              <span class="d-sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <template v-for="tile in tiles">
            <home-list-row
              :key="tile.key"
              v-bind="cardPropsFor(tile)"
              :actions="actionsFor(tile.entry)"
              :draggable="canDrag && !!tile.entry.cloud"
              @mousedown.native="$emit('press', tile)"
              @mouseup.native="$emit('press-end')"
              @dragstart.native="$emit('drag-start', tile)"
              @dragend.native="$emit('drag-end')"
              @option="$emit('option', tile.entry, $event)"
              @action="$emit('card-action', tile, $event)"
            />
            <!-- A row of its own: the buttons of the printer's row stay where they are. -->
            <tr
              v-if="tile.entry.older"
              :key="`${tile.key}-older`"
            >
              <td colspan="100">
                <new-key-note
                  short
                  :entry="tile.entry"
                />
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import HomeListRow from './HomeListRow.vue'
import NewKeyNote from './NewKeyNote.vue'
import type { CardAction, DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrinterTile } from '@/services/printers-page/model'

/** Frame 2.10, one accessible table per visible printer group. */
@Component({ components: { HomeListRow, NewKeyNote } })
export default class HomeList extends Vue {
  @Prop({ type: Array, required: true }) readonly tiles!: PrinterTile[]
  @Prop({ type: Function, required: true }) readonly cardPropsFor!: (tile: PrinterTile) => Record<string, unknown> | null
  @Prop({ type: Function, required: true }) readonly actionsFor!: (entry: DirectoryEntry) => CardAction[]
  /** Rows of printers on a cloud account can be dragged between groups, as the grid cards can. */
  @Prop({ type: Boolean, default: false }) readonly canDrag!: boolean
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

  // Phone: the columns that don't fit go; name, state and what it is doing stay, with no sideways scroll.
  @media (max-width: 699px) {
    .hlist__table :deep(th:nth-child(n+4):not(:last-child)),
    .hlist__table :deep(td:nth-child(n+4):not(:last-child)) { display: none; }
  }

  @media (max-width: 1099px) {
    .hlist__table :deep(th:nth-child(3)) { display: none; }
    .hlist__table th { padding: 8px 4px; }
  }
</style>
