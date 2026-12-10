<template>
  <AuthLayout
    step="code"
    dense
  >
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      {{ headings[screen] }}
    </h1>

    <p
      v-if="screen === 'working'"
      class="auth-text"
    >
      One moment…
    </p>

    <template v-else-if="screen === 'done'">
      <p
        class="auth-text"
        data-tid="verify-email-done"
      >
        {{ confirmed ? `${confirmed} is your MUON3D address now. Every security email goes there.` : 'Your address is confirmed.' }}
      </p>
      <AuthButton @click="next">
        {{ signedOut ? 'Sign in' : 'Your account' }}
      </AuthButton>
    </template>

    <template v-else-if="screen === 'offline'">
      <p class="auth-text">
        {{ offlineCopy }}
      </p>
      <AuthButton @click="retry">
        Try again
      </AuthButton>
    </template>

    <template v-else>
      <p
        class="auth-text"
        data-tid="verify-email-invalid"
      >
        Confirmation links work once, for a limited time. Sign in to ask for a new one from your account.
      </p>
      <AuthButton @click="next">
        Sign in
      </AuthButton>
    </template>
  </AuthLayout>
</template>

<script lang="ts">
import { defineComponent, getCurrentInstance, onBeforeUnmount, onMounted, ref } from 'vue'
import AuthButton from '../components/AuthButton.vue'
import AuthLayout from '../components/AuthLayout.vue'
import { ApiOffline, ApiProblem } from '../services/api'
import { emailTokenFromLocation, verifyEmailToken } from '../services/verify-email'

type Screen = 'working' | 'done' | 'invalid' | 'offline'

const headings: Record<Screen, string> = {
  working: 'Confirming your email',
  done: 'Your email is confirmed',
  invalid: "That link didn't work",
  offline: "You're offline"
}
const offlineCopy = "You're offline. Check your connection and try again."

export default defineComponent({
  name: 'VerifyEmail',
  components: { AuthButton, AuthLayout },
  setup () {
    const vm = getCurrentInstance()!.proxy
    let token = emailTokenFromLocation(window.location.hash, window.location.search)
    // Out of the address bar, the history and any screenshot, at once.
    if (window.location.hash || window.location.search) {
      window.history.replaceState(null, '', window.location.pathname)
    }

    const screen = ref<Screen>(token ? 'working' : 'invalid')
    const confirmed = ref('')
    const signedOut = ref(false)
    let mounted = true

    async function run () {
      if (!token) {
        screen.value = 'invalid'
        return
      }
      screen.value = 'working'
      try {
        const answer = await verifyEmailToken(token)
        token = ''
        if (!mounted) return
        confirmed.value = answer.email
        signedOut.value = answer.signedOut
        screen.value = 'done'
      } catch (error) {
        if (!mounted) return
        if (error instanceof ApiOffline) {
          screen.value = 'offline'
        } else {
          // A spent, expired or unknown link: the console answers 4xx. Anything else reads the same to the person.
          if (error instanceof ApiProblem) token = ''
          screen.value = 'invalid'
        }
      }
    }

    onMounted(() => {
      document.title = 'Confirm your email · MUON3D'
      run()
    })
    onBeforeUnmount(() => {
      mounted = false
      token = ''
    })

    function next () {
      vm.$router.push(signedOut.value || screen.value === 'invalid' ? { path: '/signin' } : { path: '/account/security' })
    }

    return { confirmed, headings, next, offlineCopy, retry: run, screen, signedOut }
  }
})
</script>
