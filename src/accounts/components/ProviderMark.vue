<template>
  <svg
    class="provider-mark"
    width="18"
    height="18"
    viewBox="0 0 24 24"
    aria-hidden="true"
    fill="currentColor"
  >
    <template v-if="provider === 'google'">
      <path
        fill="var(--brand-google-blue)"
        d="M23.99 12.27c0-.82-.07-1.61-.2-2.37H12v4.48h6.74a5.76 5.76 0 0 1-2.5 3.78v3.14h4.05c2.36-2.17 3.7-5.36 3.7-9.03Z"
      />
      <path
        fill="var(--brand-google-green)"
        d="M12 24c3.24 0 5.96-1.08 7.95-2.92l-4.05-3.14c-1.09.74-2.48 1.18-3.9 1.18-3.14 0-5.8-2.13-6.75-5H1.08v3.23A12 12 0 0 0 12 24Z"
      />
      <path
        fill="var(--brand-google-yellow)"
        d="M5.25 14.12a7.2 7.2 0 0 1 0-4.24V6.65H1.08a12 12 0 0 0 0 10.7l4.17-3.23Z"
      />
      <path
        fill="var(--brand-google-red)"
        d="M12 4.88c1.75 0 3.32.6 4.55 1.78l3.41-3.4A11.48 11.48 0 0 0 12 0 12 12 0 0 0 1.08 6.65l4.17 3.23c.95-2.87 3.61-5 6.75-5Z"
      />
    </template>
    <template v-else-if="provider === 'microsoft'">
      <path
        fill="var(--brand-microsoft-red)"
        d="M1 1h10.5v10.5H1z"
      />
      <path
        fill="var(--brand-microsoft-green)"
        d="M12.5 1H23v10.5H12.5z"
      />
      <path
        fill="var(--brand-microsoft-blue)"
        d="M1 12.5h10.5V23H1z"
      />
      <path
        fill="var(--brand-microsoft-yellow)"
        d="M12.5 12.5H23V23H12.5z"
      />
    </template>
    <path
      v-else
      :d="provider === 'apple' ? mdiApple : mdiGithub"
    />
  </svg>
</template>

<script lang="ts">
import { mdiApple, mdiGithub } from '@mdi/js'
import { defineComponent, type PropType } from 'vue'
import type { ProviderId } from '../services/providers'

export default defineComponent({
  name: 'ProviderMark',
  props: {
    provider: { type: String as PropType<ProviderId>, required: true }
  },
  setup () {
    return { mdiApple, mdiGithub }
  }
})
</script>

<style scoped>
.provider-mark {
  --brand-google-blue: #4285f4;
  --brand-google-green: #34a853;
  --brand-google-yellow: #fbbc05;
  --brand-google-red: #ea4335;
  --brand-microsoft-red: #f25022;
  --brand-microsoft-green: #7fba00;
  --brand-microsoft-blue: #00a4ef;
  --brand-microsoft-yellow: #ffb900;
  display: block;
}
</style>
