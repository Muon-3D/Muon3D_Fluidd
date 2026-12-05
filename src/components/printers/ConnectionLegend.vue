<template>
  <ul
    v-if="items.length > 1"
    class="connection-legend"
    data-tid="connection-legend"
    role="list"
  >
    <li
      v-for="item in items"
      :key="item.label"
      class="connection-legend__item"
    >
      <frame-icon :name="item.icon" />
      <span class="connection-legend__label">{{ item.label }}</span>
      <span class="connection-legend__description">{{ item.description }}</span>
    </li>
  </ul>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import { CONNECTION_COPY, type ConnectionKind } from '@/services/printers-page/route-icons'

const LEGEND_ORDER = ['wifi', 'bt', 'cloud', 'shared'] as const

@Component({ components: { FrameIcon } })
export default class ConnectionLegend extends Vue {
  @Prop({ type: Array, required: true })
  readonly kinds!: readonly ConnectionKind[]

  get items () {
    return LEGEND_ORDER.filter(kind => this.kinds.includes(kind)).map(kind => CONNECTION_COPY[kind])
  }
}
</script>

<style lang="scss" scoped>
  .connection-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 16px;
    padding: 0;
    list-style: none;
  }

  .connection-legend__item {
    display: flex;
    align-items: baseline;
    max-width: 100%;
    gap: 6px;

    .frame-icon {
      align-self: flex-start;
      width: 14px;
      height: 14px;
      color: var(--m3d-accent);
    }
  }

  .connection-legend__label {
    flex: none;
    color: var(--m3d-text);
    font-size: 11.5px;
    font-weight: 500;
  }

  .connection-legend__description {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    color: var(--m3d-text-muted);
    font-size: 12.5px;
  }

  @media (width < 600px) {
    .connection-legend {
      display: none;
    }
  }
</style>
