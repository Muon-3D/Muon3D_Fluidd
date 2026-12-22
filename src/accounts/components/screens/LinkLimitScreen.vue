<template>
  <div class="link-limit">
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      Too many sign-in links
    </h1>
    <p class="auth-text">
      You can ask for 5 links an hour. Try again in <Countdown
        :key="restart"
        :retry-after-s="seconds"
        @done="ready = true"
      />, or sign in another way.
    </p>
    <AuthButton
      v-if="passkey"
      @click="$emit('passkey')"
    >
      <template #icon>
        <svg viewBox="0 0 24 24"><path :d="keyIcon" /></svg>
      </template>
      Sign in with a passkey
    </AuthButton>
    <AuthButton
      v-if="password"
      variant="secondary"
      @click="$emit('password')"
    >
      Use your password
    </AuthButton>
    <AuthButton
      variant="secondary"
      :disabled="!ready"
      :aria-describedby="ready ? undefined : 'link-limit-wait'"
      @click="$emit('resend')"
    >
      <template v-if="ready">
        Send a new link
      </template>
      <template v-else>
        New link in <span id="link-limit-wait"><Countdown
          :key="restart"
          :retry-after-s="seconds"
        /></span>
      </template>
    </AuthButton>
  </div>
</template>

<script lang="ts">
import { mdiKeyOutline } from '@mdi/js'
import { defineComponent, ref } from 'vue'
import AuthButton from '../AuthButton.vue'
import Countdown from '../Countdown.vue'

export default defineComponent({
  name: 'LinkLimitScreen',
  components: { AuthButton, Countdown },
  props: {
    seconds: { type: Number, required: true },
    passkey: Boolean,
    password: Boolean
  },
  emits: ['passkey', 'password', 'resend'],
  setup () {
    return { ready: ref(false), restart: 0, keyIcon: mdiKeyOutline }
  }
})
</script>

<style scoped>
.link-limit {
  display: flex;
  flex-direction: column;
  gap: var(--auth-gap, 16px);
}
</style>
