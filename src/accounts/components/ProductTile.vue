<template>
  <div class="product">
    <span class="product__tile">
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width="40"
        height="40"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path :d="glyph" />
      </svg>
    </span>
    <span
      v-if="name"
      class="product__name"
    >{{ name }}</span>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue'

const printer = 'M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6zM6 12h.01'
const library = 'M4 6v14M9 4v16m5-14v14m3-13 4 12'
const layers = 'm12 2 10 5-10 5L2 7zm10 10-10 5-10-5m20 5-10 5-10-5'
const phone = 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm5 16h.01'
const user = 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m12-14a4 4 0 1 1-8 0 4 4 0 0 1 8 0'

export default defineComponent({
  name: 'ProductTile',
  props: {
    clientId: { type: String, default: '' },
    name: { type: String, default: '' }
  },
  computed: {
    glyph (): string {
      switch (this.clientId) {
        case 'fluidd': return printer
        case 'library':
        case 'models': return library
        case 'slicer': return layers
        case 'muon3d-app': return phone
        default: return user
      }
    }
  }
})
</script>

<style scoped>
.product {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}

.product__tile {
  display: grid;
  place-items: center;
  width: 64px;
  height: 64px;
  border-radius: var(--m3d-radius-md);
  background: var(--m3d-surface-2);
  color: var(--m3d-accent);
}

.product__name {
  margin-top: -4px;
  color: var(--m3d-text);
  font-size: 16px;
  font-weight: 600;
}
</style>
