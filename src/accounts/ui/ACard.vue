<template>
  <section
    class="a-card"
    :class="{
      'a-card--danger': tone === 'danger',
      'a-card--muted': muted,
      'a-card--flush': flush
    }"
  >
    <header
      v-if="title || $slots.header || $slots.end"
      class="a-card__head"
    >
      <div class="a-card__title-wrap">
        <AIcon
          v-if="icon"
          :name="icon"
          :size="20"
          class="a-card__icon"
        />
        <slot name="header">
          <h2
            v-if="title"
            class="a-card__title"
          >
            {{ title }}
          </h2>
        </slot>
      </div>
      <div
        v-if="$slots.end"
        class="a-card__end"
      >
        <slot name="end" />
      </div>
    </header>
    <slot />
  </section>
</template>

<script lang="ts">
import { defineComponent, type PropType } from 'vue'
import AIcon from './AIcon.vue'

export default defineComponent({
  name: 'ACard',
  components: { AIcon },
  props: {
    title: { type: String, default: '' },
    icon: { type: String, default: '' },
    tone: { type: String as PropType<'default' | 'danger'>, default: 'default' },
    muted: Boolean,
    flush: Boolean
  }
})
</script>

<style scoped>
.a-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 20px;
  border-radius: var(--m3d-radius-md);
  background: var(--m3d-surface);
  color: var(--m3d-text);
  min-width: 0;
}

.a-card--muted {
  background: var(--m3d-surface-2);
}

.a-card--danger {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--m3d-danger) 70%, transparent);
}

.a-card--flush {
  padding: 0;
  gap: 0;
  overflow: hidden;
}

.a-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 28px;
}

.a-card__title-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.a-card__icon {
  color: var(--m3d-accent);
}

.a-card__title {
  margin: 0;
  font: 600 17px / 1.3 var(--m3d-font-title);
  letter-spacing: -0.01em;
}

.a-card--danger .a-card__title {
  color: var(--m3d-danger);
}

.a-card__end {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

@media (max-width: 899px) {
  .a-card:not(.a-card--flush) {
    padding: 16px;
  }
}
</style>
