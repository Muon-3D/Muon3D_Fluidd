<template>
  <p
    class="auth-sub"
    data-tid="spam-hint"
  >
    {{ SPAM_HINT }}
  </p>
</template>

<script lang="ts">
import { defineComponent } from 'vue'

/** One wording for every screen that says we emailed someone (KAN-12420). */
export const SPAM_HINT = "Can't find it? Check your spam or junk folder."

export default defineComponent({
  name: 'SpamHint',
  setup () {
    return { SPAM_HINT }
  }
})
</script>
