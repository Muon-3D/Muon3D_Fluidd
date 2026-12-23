<template>
  <div
    class="a-err"
    :class="{ 'a-err--compact': compact }"
    role="alert"
  >
    <AIcon
      name="triangle-alert"
      :size="compact ? 16 : 22"
      class="a-err__icon"
    />
    <div class="a-err__text">
      <p class="a-err__title">
        {{ title }}
      </p>
      <p
        v-if="!compact && unaffected"
        class="a-err__sub"
      >
        {{ unaffected }}
      </p>
      <button
        v-if="refLine"
        type="button"
        class="a-err__ref"
        title="Click to copy error reference"
        @click="copyRef"
      >
        {{ refLine }}
      </button>
    </div>
    <AButton
      :variant="compact ? 'text' : 'primary'"
      size="sm"
      @click="$emit('retry')"
    >
      {{ action }}
    </AButton>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue'
import AButton from './AButton.vue'
import AIcon from './AIcon.vue'
import { showToast } from './toast'

export default defineComponent({
  name: 'AErrorCard',
  components: { AButton, AIcon },
  props: {
    title: { type: String, default: "We couldn't load this page." },
    unaffected: { type: String, default: "Your printers keep working and you're still signed in." },
    action: { type: String, default: 'Try again' },
    code: { type: String, default: '' },
    requestId: { type: String, default: '' },
    compact: Boolean
  },
  emits: ['retry'],
  setup (props) {
    const refLine = computed(() => [props.code, props.requestId].filter(Boolean).join(' · '))
    async function copyRef () {
      if (!refLine.value) return
      try {
        await navigator.clipboard.writeText(refLine.value)
        showToast({ kind: 'info', text: 'Copied' })
      } catch {
        // Ignore clipboard errors in non-secure contexts.
      }
    }
    return { refLine, copyRef }
  }
})
</script>

<style scoped>
.a-err {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding: 20px;
  border-radius: var(--m3d-radius-md);
  background: var(--m3d-surface);
}

.a-err--compact {
  align-items: center;
  padding: 8px 0;
  background: transparent;
}

.a-err__icon {
  color: var(--m3d-warning);
  margin-top: 2px;
}

.a-err__text {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.a-err__title {
  margin: 0;
  color: var(--m3d-text);
  font: 600 15px / 1.3 var(--m3d-font-sans);
}

.a-err--compact .a-err__title {
  color: var(--m3d-text-muted);
  font: 400 13px / 1.4 var(--m3d-font-sans);
}

.a-err__sub {
  margin: 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.a-err__ref {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--m3d-text-subtle);
  font: 500 12px / 1.4 var(--m3d-font-mono);
  cursor: pointer;
}

.a-err__ref:hover {
  color: var(--m3d-text-muted);
}
</style>
