<template>
  <div
    v-if="open"
    class="a-dialog-scrim"
    @click.self="close"
    @keydown.esc.stop="close"
  >
    <div
      ref="panel"
      class="a-dialog"
      :role="danger ? 'alertdialog' : 'dialog'"
      aria-modal="true"
      :aria-labelledby="titleId"
      tabindex="-1"
      @keydown.tab="wrapTab"
    >
      <div class="a-dialog__head">
        <span
          v-if="eyebrow"
          class="a-dialog__eyebrow"
          :class="{ 'a-dialog__eyebrow--danger': danger }"
        >{{ eyebrow }}</span>
        <h2
          :id="titleId"
          class="a-dialog__title"
        >
          {{ title }}
        </h2>
      </div>
      <div class="a-dialog__body">
        <slot />
      </div>
      <div
        v-if="$slots.actions"
        class="a-dialog__actions"
      >
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, nextTick, ref, watch } from 'vue'
import { wrapTab } from './modal-focus'

let nextDialogId = 0

export default defineComponent({
  name: 'ADialog',
  props: {
    open: Boolean,
    title: { type: String, required: true },
    eyebrow: { type: String, default: '' },
    danger: Boolean,
    persistent: Boolean
  },
  emits: ['close'],
  setup (props, { emit }) {
    const titleId = `a-dialog-${++nextDialogId}`
    const panel = ref<HTMLElement>()
    let opener: HTMLElement | null = null

    watch(() => props.open, async isOpen => {
      if (isOpen) {
        opener = document.activeElement as HTMLElement | null
        await nextTick()
        const firstInput = panel.value?.querySelector<HTMLElement>('[data-dialog-initial], input:not([hidden]):not([disabled]), textarea:not([disabled])')
        const cancelBtn = panel.value?.querySelector<HTMLElement>('[data-dialog-cancel]')
        ;(firstInput || cancelBtn || panel.value)?.focus()
      } else {
        opener?.focus?.()
        opener = null
      }
    })

    function close () {
      if (props.persistent) return
      emit('close')
    }

    return { wrapTab, titleId, panel, close }
  }
})
</script>

<style scoped>
.a-dialog-scrim {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: center;
  padding: 16px;
  background: color-mix(in srgb, var(--m3d-overlay) 50%, transparent);
}

.a-dialog {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: min(480px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  overflow-y: auto;
  padding: 22px 22px 20px;
  border-radius: var(--m3d-radius-lg);
  background: var(--m3d-surface);
  color: var(--m3d-text);
  box-shadow: var(--m3d-glass-edge), var(--m3d-shadow-float);
  outline: none;
}

.a-dialog__head {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.a-dialog__eyebrow {
  color: var(--m3d-accent-text);
  font: 600 12px / 1.2 var(--m3d-font-sans);
}

.a-dialog__eyebrow--danger {
  color: var(--m3d-danger);
}

.a-dialog__title {
  margin: 0;
  font: 600 19px / 1.25 var(--m3d-font-title);
}

.a-dialog__body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  color: var(--m3d-text-muted);
  font-size: 14px;
  line-height: 1.45;
}

.a-dialog__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

@media (max-width: 599px) {
  .a-dialog {
    padding: 20px 18px 18px;
  }

  .a-dialog__actions {
    flex-direction: column;
  }
}
</style>
