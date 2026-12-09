<template>
  <div
    class="a-seg"
    role="radiogroup"
    :aria-label="label"
  >
    <button
      v-for="(option, index) in options"
      :key="option.value"
      type="button"
      role="radio"
      class="a-seg__item"
      :class="{ 'a-seg__item--on': option.value === value, 'a-seg__item--disabled': option.disabled }"
      :aria-checked="option.value === value ? 'true' : 'false'"
      :aria-disabled="option.disabled ? 'true' : undefined"
      :title="option.title"
      @click="select(option)"
      @keydown="onKey($event, index)"
    >
      <AIcon
        v-if="option.icon"
        :name="option.icon"
        :size="14"
      />
      <span>{{ option.label }}</span>
      <em
        v-if="option.count !== undefined"
        class="a-seg__count"
      >{{ option.count }}</em>
    </button>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from 'vue'
import AIcon from './AIcon.vue'

export interface SegOption {
  value: string
  label: string
  icon?: string
  count?: number
  disabled?: boolean
  title?: string
}

export default defineComponent({
  name: 'ASegmented',
  components: { AIcon },
  props: {
    value: { type: String, required: true },
    options: { type: Array as PropType<SegOption[]>, required: true },
    label: { type: String, required: true }
  },
  emits: ['input'],
  methods: {
    select (option: SegOption) {
      if (option.disabled) return
      this.$emit('input', option.value)
    },
    onKey (event: KeyboardEvent, index: number) {
      const enabled = this.options.map((o, i) => ({ o, i })).filter(x => !x.o.disabled)
      if (!enabled.length) return
      const pos = enabled.findIndex(x => x.i === index)
      let target: { o: SegOption, i: number } | undefined
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') target = enabled[(pos + 1) % enabled.length]
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') target = enabled[(pos - 1 + enabled.length) % enabled.length]
      else if (event.key === 'Home') target = enabled[0]
      else if (event.key === 'End') target = enabled[enabled.length - 1]
      if (!target) return
      event.preventDefault()
      this.$emit('input', target.o.value)
      const buttons = this.$el.querySelectorAll('button')
      buttons[target.i]?.focus()
    }
  }
})
</script>

<style scoped>
.a-seg {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-fill);
  max-width: 100%;
}

.a-seg__item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--m3d-radius-pill);
  background: transparent;
  /* the plain muted grey is 3.96:1 on the track; a step toward the text colour clears 4.5:1 */
  color: color-mix(in srgb, var(--m3d-text-muted) 70%, var(--m3d-text));
  font: 500 13px / 1 var(--m3d-font-sans);
  cursor: pointer;
}

.a-seg__item--on {
  background: var(--m3d-segment);
  color: var(--m3d-text);
  font-weight: 600;
  box-shadow: 0 3px 8px rgb(0 0 0 / 28%);
}

.a-seg__item--disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.a-seg__item:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--m3d-bg), 0 0 0 4px var(--m3d-focus-ring);
}

.a-seg__count {
  font: 500 12px / 1 var(--m3d-font-mono);
  font-style: normal;
  opacity: 0.8;
}
</style>
