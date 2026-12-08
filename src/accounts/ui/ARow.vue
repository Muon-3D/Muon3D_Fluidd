<template>
  <div class="a-row">
    <div class="a-row__text">
      <div class="a-row__title">
        {{ title }}
      </div>
      <div
        v-if="help || $slots.help"
        class="a-row__help"
      >
        <slot name="help">
          {{ help }}
        </slot>
      </div>
    </div>
    <div class="a-row__ctl">
      <slot />
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue'

export default defineComponent({
  name: 'ARow',
  props: {
    title: { type: String, required: true },
    help: { type: String, default: '' }
  }
})
</script>

<style scoped>
.a-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 16px;
  align-items: center;
  min-height: 60px;
  padding: 10px 0;
  border-top: 1px solid var(--m3d-border);
}

.a-row:first-child {
  border-top: 0;
}

.a-row__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.a-row__title {
  color: var(--m3d-text);
  font: 600 14px / 1.35 var(--m3d-font-sans);
}

.a-row__help {
  color: var(--m3d-text-muted);
  font-size: 13px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.a-row__ctl {
  display: flex;
  align-items: center;
  gap: 8px;
}

@media (max-width: 599px) {
  .a-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
  }
}
</style>
