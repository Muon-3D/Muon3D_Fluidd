<template>
  <div class="link-limit">
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      Too many sign-in links
    </h1>
    <p class="auth-text">
      You can ask for 5 links an hour.
      <template v-if="wait.remaining">
        Try again in <span class="link-time">{{ wait.text }}</span>, or sign in another way.
      </template>
      <template v-else>
        You can ask for a new link now.
      </template>
      <span
        class="auth-visually-hidden"
        aria-live="polite"
        aria-atomic="true"
      >{{ wait.remaining ? wait.announcement : 'You can ask for a new link now.' }}</span>
    </p>
    <slot />
    <AuthButton
      v-if="passkey"
      :disabled="busy"
      @click="$emit('passkey')"
    >
      <template #icon>
        <svg viewBox="0 0 24 24"><path :d="keyIcon" /></svg>
      </template>
      Sign in with a passkey
    </AuthButton>
    <AuthButton
      v-if="password"
      :disabled="busy"
      variant="secondary"
      @click="$emit('password')"
    >
      Use your password
    </AuthButton>
    <AuthButton
      variant="secondary"
      :disabled="!!wait.remaining || busy"
      :loading="busy"
      :aria-describedby="!wait.remaining ? undefined : 'link-limit-wait'"
      @click="$emit('resend')"
    >
      <template v-if="!wait.remaining">
        Send a new link
      </template>
      <template v-else>
        New link in <span
          id="link-limit-wait"
          class="link-time"
        >{{ wait.text }}</span>
      </template>
    </AuthButton>
  </div>
</template>

<script lang="ts">
import { mdiKeyOutline } from '@mdi/js'
import { defineComponent, type PropType } from 'vue'
import AuthButton from '../AuthButton.vue'
import type { LinkWait } from './link-wait'

export default defineComponent({
  name: 'LinkLimitScreen',
  components: { AuthButton },
  props: {
    wait: { type: Object as PropType<LinkWait>, required: true },
    busy: Boolean,
    passkey: Boolean,
    password: Boolean
  },
  emits: ['passkey', 'password', 'resend'],
  setup () {
    return { keyIcon: mdiKeyOutline }
  }
})
</script>

<style scoped>
.link-limit {
  display: flex;
  flex-direction: column;
  gap: var(--auth-gap, 16px);
}

.link-time {
  font-family: var(--m3d-font-mono);
  font-variant-numeric: tabular-nums;
}
</style>
