<template>
  <div
    v-if="open"
    class="a-sheet-scrim"
    @click.self="requestClose"
    @keydown.esc.stop="requestClose"
  >
    <div
      ref="panel"
      class="a-sheet"
      :style="{ '--sheet-w': width + 'px' }"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      tabindex="-1"
      @keydown.tab="wrapTab"
    >
      <span
        class="a-sheet__grab"
        aria-hidden="true"
      />
      <button
        type="button"
        class="a-sheet__close"
        aria-label="Close"
        @click="requestClose"
      >
        <AIcon
          name="x"
          :size="16"
        />
      </button>
      <div class="a-sheet__head">
        <span
          v-if="icon"
          class="a-sheet__icon"
        ><AIcon
          :name="icon"
          :size="22"
        /></span>
        <span
          v-if="eyebrow"
          class="a-sheet__eyebrow"
        >{{ eyebrow }}</span>
        <h2
          :id="titleId"
          class="a-sheet__title"
        >
          {{ title }}
        </h2>
      </div>
      <div class="a-sheet__body">
        <slot />
      </div>
      <div
        v-if="$slots.footer"
        class="a-sheet__footer"
      >
        <slot name="footer" />
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, nextTick, ref, watch, type PropType } from 'vue'
import { wrapTab } from './modal-focus'
import AIcon from './AIcon.vue'

let nextSheetId = 0

export default defineComponent({
  name: 'ASheet',
  components: { AIcon },
  props: {
    open: Boolean,
    title: { type: String, required: true },
    icon: { type: String, default: '' },
    eyebrow: { type: String, default: '' },
    width: { type: Number, default: 420 },
    beforeClose: { type: Function as PropType<() => boolean | Promise<boolean>>, default: undefined }
  },
  emits: ['close'],
  setup (props, { emit }) {
    const titleId = `a-sheet-${++nextSheetId}`
    const panel = ref<HTMLElement>()

    let opener: HTMLElement | null = null
    watch(() => props.open, async isOpen => {
      if (!isOpen) {
        opener?.focus?.()
        opener = null
        return
      }
      opener = document.activeElement as HTMLElement | null
      await nextTick()
      const firstInput = panel.value?.querySelector<HTMLElement>('input:not([disabled]), textarea:not([disabled])')
      ;(firstInput || panel.value)?.focus()
    })

    async function requestClose () {
      if (props.beforeClose) {
        const ok = await props.beforeClose()
        if (!ok) return
      }
      emit('close')
    }

    return { wrapTab, titleId, panel, requestClose }
  }
})
</script>

<style scoped>
.a-sheet-scrim {
  position: fixed;
  inset: 0;
  z-index: 55;
  display: flex;
  justify-content: flex-end;
  background: color-mix(in srgb, var(--m3d-overlay) 50%, transparent);
}

.a-sheet {
  position: relative;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: min(var(--sheet-w, 420px), 100vw);
  height: 100%;
  padding: 24px 28px;
  border-radius: var(--m3d-radius-lg) 0 0 var(--m3d-radius-lg);
  background: var(--m3d-surface);
  color: var(--m3d-text);
  box-shadow: var(--m3d-glass-edge), var(--m3d-shadow-float);
  outline: none;
}

.a-sheet__grab {
  display: none;
}

.a-sheet__close {
  position: absolute;
  top: 20px;
  right: 22px;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--m3d-surface-2);
  color: var(--m3d-text-muted);
  cursor: pointer;
}

.a-sheet__close:hover {
  color: var(--m3d-text);
}

.a-sheet__close:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--m3d-bg), 0 0 0 5px var(--m3d-focus-ring);
}

.a-sheet__icon {
  grid-row: 1 / 3;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: var(--m3d-fill);
}

.a-sheet__head {
  display: grid;
  align-items: center;
  gap: 4px 12px;
  padding-right: 40px;
}

.a-sheet__head:has(.a-sheet__icon) { grid-template-columns: auto 1fr; }

.a-sheet__eyebrow {
  color: var(--m3d-accent-text);
  font: 600 12px / 1.2 var(--m3d-font-sans);
}

.a-sheet__title {
  margin: 0;
  font: 600 19px / 1.25 var(--m3d-font-title);
}

.a-sheet__body {
  flex: 1 1 auto;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.a-sheet__footer {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--m3d-border);
}

@media (max-width: 599px) {
  .a-sheet-scrim {
    align-items: flex-end;
  }

  .a-sheet {
    width: 100%;
    height: auto;
    max-height: calc(100vh - 24px);
    max-height: calc(100dvh - 24px);
    padding: 20px 18px 18px;
    border-radius: var(--m3d-radius-md) var(--m3d-radius-md) 0 0;
  }

  .a-sheet__grab {
    display: block;
    width: 36px;
    height: 5px;
    margin: -10px auto 0;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-fill-strong);
  }
}
</style>
