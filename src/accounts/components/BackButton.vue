<template>
  <AuthButton
    variant="quiet"
    class="back-button"
    :disabled="disabled"
    @click="$emit('click', $event)"
  >
    <template #icon>
      <svg
        viewBox="0 0 24 24"
        fill="currentColor"
      >
        <path :d="chevronLeft" />
      </svg>
    </template>
    Back
  </AuthButton>
</template>

<script lang="ts">
import { mdiChevronLeft } from '@mdi/js'
import { defineComponent } from 'vue'
import AuthButton from './AuthButton.vue'

export default defineComponent({
  name: 'BackButton',
  components: { AuthButton },
  props: {
    disabled: Boolean
  },
  emits: ['click'],
  data () {
    return { chevronLeft: mdiChevronLeft }
  }
})
</script>

<style lang="scss" scoped>
.back-button {
  align-self: flex-start;
  width: auto;
  min-width: 24px;
  height: auto;
  min-height: 32px;
  gap: 4px;
  margin: 0 0 -8px -6px;
  padding: 4px 10px 4px 4px;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;

  &[aria-disabled] {
    background: transparent;
    opacity: 0.45;
  }
}
</style>
