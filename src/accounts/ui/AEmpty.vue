<template>
  <div class="a-empty">
    <h3 class="a-empty__title">
      {{ title }}
    </h3>
    <p
      v-if="line"
      class="a-empty__line"
    >
      {{ line }}
    </p>
    <div
      v-if="$slots.default"
      class="a-empty__actions"
    >
      <slot />
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue'

export default defineComponent({
  name: 'AEmpty',
  props: {
    title: { type: String, required: true },
    line: { type: String, default: '' }
  }
})
</script>

<style scoped>
.a-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 24px;
  border: 1px dashed var(--m3d-border-strong);
  border-radius: var(--m3d-radius-float);
  text-align: center;
}

.a-empty__title {
  margin: 0;
  color: var(--m3d-text);
  font: 600 15px / 1.3 var(--m3d-font-sans);
}

.a-empty__line {
  margin: 0;
  max-width: 44ch;
  color: var(--m3d-text-muted);
  font-size: 13px;
  line-height: 1.45;
}

.a-empty__actions {
  margin-top: 8px;
}
</style>
