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

    <template v-else-if="screen === 'server'">
      <p
        class="auth-text"
        data-tid="verify-email-server"
      >
        We couldn't confirm your address just now. Your link has not been used up. Try again in a moment.
      </p>
      <AuthButton @click="retry">
        Retry
      </AuthButton>
    </template>

    <template v-else-if="screen === 'taken'">
      <p
        class="auth-text"
        data-tid="verify-email-taken"
      >
        That address is already in use by another MUON3D account, so it can't be confirmed here.
      </p>
      <AuthButton @click="next">
        Sign in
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

type Screen = 'working' | 'done' | 'invalid' | 'offline' | 'server' | 'taken'

const headings: Record<Screen, string> = {
  working: 'Confirming your email',
  done: 'Your email is confirmed',
  invalid: "That link didn't work",
  offline: "You're offline",
  server: 'Something went wrong on our side',
  taken: 'That address is already in use'
}
const offlineCopy = "You're offline. Check your connection and try again."

export default defineComponent({
  name: 'VerifyEmail',
  components: { AuthButton, AuthLayout },
  setup () {
    const vm = getCurrentInstance()!.proxy
    let token = emailTokenFromLocation(window.location.hash)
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
          const status = error instanceof ApiProblem ? error.status : 0
          if (status >= 500 || status === 0) {
            // Our side, or an unreadable answer: the link may still be good, so keep the token for a retry.
            screen.value = 'server'
          } else if (status === 409) {
            // The console used the token, and another account now uses that address.
            token = ''
            screen.value = 'taken'
          } else {
            // 400/401/410: a spent, expired or unknown link.
            token = ''
            screen.value = 'invalid'
          }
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
      vm.$router.push(signedOut.value || screen.value === 'invalid' || screen.value === 'taken' ? { path: '/signin' } : { path: '/account/security' })
    }

    return { confirmed, headings, next, offlineCopy, retry: run, screen, signedOut }
  }
})
</script>
