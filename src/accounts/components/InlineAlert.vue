<template>
  <div class="inline-alert">
    <div
      class="inline-alert__body"
      :class="'inline-alert__body--' + variant"
      :role="variant === 'danger' ? 'alert' : 'status'"
    >
      <svg
        class="inline-alert__icon"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path :d="variant === 'danger' ? mdiAlertCircleOutline : mdiInformationOutline" />
      </svg>
      <div class="inline-alert__content">
        <slot />
        <div
          v-if="code && requestId"
          class="inline-alert__details"
        >
          <span>Code {{ code }} · Request {{ requestId }}</span>
          <button
            type="button"
            class="inline-alert__copy auth-link"
            @click="copy"
          >
            Copy
          </button>
        </div>
      </div>
    </div>
    <!-- One status region per alert: a danger alert is role=alert, so its copy
         result is the status; otherwise the body is already the status and the
         copy result is a plain polite live span (no second status role). -->
    <span
      class="auth-visually-hidden"
      :role="variant === 'danger' ? 'status' : undefined"
      :aria-live="variant === 'danger' ? undefined : 'polite'"
    >{{ copyStatus }}</span>
  </div>
</template>

<script lang="ts">
import { mdiAlertCircleOutline, mdiInformationOutline } from '@mdi/js'
import { defineComponent, type PropType } from 'vue'

export default defineComponent({
  name: 'InlineAlert',
  props: {
    variant: { type: String as PropType<'danger' | 'warning' | 'info'>, default: 'info' },
    code: { type: String, default: '' },
    requestId: { type: String, default: '' }
  },
  data () {
    return {
      mdiAlertCircleOutline,
      mdiInformationOutline,
      copyStatus: '',
      copyRequest: 0,
      copyTimer: undefined as number | undefined
    }
  },
  beforeDestroy () {
    this.copyRequest++
    window.clearTimeout(this.copyTimer)
  },
  methods: {
    async copy () {
      const request = ++this.copyRequest
      window.clearTimeout(this.copyTimer)
      this.copyTimer = undefined
      this.copyStatus = ''
      let status = 'Copied'
      try {
        await navigator.clipboard.writeText(`${this.code} ${this.requestId}`)
      } catch {
        status = 'Could not copy'
      }
      if (request !== this.copyRequest) return

      this.copyStatus = status
      this.copyTimer = window.setTimeout(() => {
        this.copyStatus = ''
        this.copyTimer = undefined
      }, 2000)
    }
  }
})
</script>

<style lang="scss" scoped>
.inline-alert__body {
  --inline-alert-status: var(--m3d-accent);
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 12px 14px;
  border-radius: var(--m3d-radius-float);
  background: color-mix(in srgb, var(--inline-alert-status) 14%, transparent);
  color: var(--m3d-text);
  font: 400 14px / 20px var(--m3d-font-sans);
  animation: inline-alert-appear var(--m3d-motion-fast) var(--m3d-ease-enter);
}

.inline-alert__body--danger {
  --inline-alert-status: var(--m3d-danger);
}

.inline-alert__body--warning {
  --inline-alert-status: var(--m3d-warning);
}

.inline-alert__icon {
  flex: 0 0 20px;
  height: 20px;
  fill: var(--inline-alert-status);
}

.inline-alert__content {
  min-width: 0;

  ::v-deep a.auth-link {
    color: color-mix(in srgb, var(--m3d-accent-text) 75%, var(--m3d-text));
  }
}

.inline-alert__details {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 8px;
  color: color-mix(in srgb, var(--m3d-text-muted) 75%, var(--m3d-text));
  font: 400 12px / 16px var(--m3d-font-mono);
  overflow-wrap: anywhere;
}

.inline-alert__copy {
  min-width: 28px;
  min-height: 28px;
  padding: 0;
  border: 0;
  background: transparent;
  color: color-mix(in srgb, var(--m3d-accent-text) 80%, var(--m3d-text));
  font: 500 13px / 18px var(--m3d-font-sans);
  cursor: pointer;

  &:focus-visible {
    outline: 3px solid var(--m3d-focus-ring);
    outline-offset: 2px;
  }
}

@keyframes inline-alert-appear {
  from { opacity: 0; }
  to { opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .inline-alert__body { animation: none; }
}
</style>
