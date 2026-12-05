<template>
  <div class="account-chip">
    <span
      class="account-chip__avatar"
      aria-hidden="true"
    >{{ initial }}</span>
    <span class="account-chip__email">{{ email }}</span>
    <button
      v-if="!masked"
      class="account-chip__change"
      type="button"
      :aria-label="`Change email (${email})`"
      @click="$emit('change')"
    >
      Change
    </button>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue'

export default defineComponent({
  name: 'AccountChip',
  props: {
    email: { type: String, required: true },
    name: { type: String, default: '' },
    masked: Boolean
  },
  emits: ['change'],
  computed: {
    initial (): string {
      const [initial = ''] = this.name?.trim() || this.email
      return initial.toUpperCase()
    }
  }
})
</script>

<style scoped>
.account-chip {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  box-sizing: border-box;
  max-width: 100%;
  min-height: 40px;
  padding: 4px 6px 4px 4px;
  gap: 10px;
  border-radius: 20px;
  background: var(--m3d-fill);
}

.account-chip__avatar {
  display: flex;
  flex: 0 0 30px;
  align-items: center;
  justify-content: center;
  height: 30px;
  border-radius: 50%;
  background: var(--m3d-accent-soft);
  color: var(--m3d-accent);
  font: 600 13px / 1 var(--m3d-font-sans);
}

.account-chip__email {
  color: var(--m3d-text);
  font-size: 15px;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.account-chip__change {
  min-height: 30px;
  margin-left: 4px;
  padding: 0 10px;
  border: 0;
  border-left: 1px solid var(--m3d-border);
  background: transparent;
  /* The chip fill is darker than the page in the light theme. */
  color: color-mix(in srgb, var(--m3d-accent-text) 85%, var(--m3d-text));
  font: 500 13px var(--m3d-font-sans);
  cursor: pointer;
}

.account-chip__change:hover {
  text-decoration: underline;
}

.account-chip .account-chip__change:focus-visible {
  outline: 3px solid var(--m3d-accent-text);
  outline-offset: 2px;
}
</style>
