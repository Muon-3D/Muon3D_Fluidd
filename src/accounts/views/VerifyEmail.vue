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

    <template v-if="screen === 'ready'">
      <p
        class="auth-text"
        data-tid="verify-email-ready"
      >
        Press the button to confirm this email address for your MUON3D account.
      </p>
      <AuthButton @click="run">
        Confirm my email
      </AuthButton>
    </template>

    <p
      v-else-if="screen === 'working'"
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
        Sign in
      </AuthButton>
    </template>

    <template v-else-if="screen === 'already'">
      <p
        class="auth-text"
        data-tid="verify-email-already"
      >
        This email is already verified. Sign in to continue.
      </p>
      <AuthButton @click="next">
        Sign in
      </AuthButton>
    </template>

    <template v-else-if="screen === 'newer'">
      <p
        class="auth-text"
        data-tid="verify-email-newer"
      >
        {{ resent ? 'We sent a new link. Check your email.' : 'We sent a newer link. Open the latest mail.' }}
      </p>
      <SpamHint />
      <AuthButton
        v-if="canResend && !resent"
        variant="secondary"
        :loading="resending"
        @click="resend"
      >
        Send a new link
      </AuthButton>
      <AuthButton
        v-if="!canResend"
        variant="secondary"
        @click="next"
      >
        Sign in to get a new one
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
        {{ resent
          ? 'We sent a new link. Check your email.'
          : canResend
            ? 'Confirmation links work once, for a limited time. We can send you a new one.'
            : 'Confirmation links work once, for a limited time. Sign in to ask for a new one from your account.' }}
      </p>
      <AuthButton
        v-if="canResend && !resent"
        :loading="resending"
        @click="resend"
      >
        Send a new link
      </AuthButton>
      <SpamHint v-if="resent" />
      <AuthButton
        :variant="canResend && !resent ? 'secondary' : 'primary'"
        @click="next"
      >
        Sign in
      </AuthButton>
    </template>
  </AuthLayout>
</template>

<script lang="ts">
import { defineComponent, getCurrentInstance, onBeforeUnmount, onMounted, ref } from 'vue'
import AuthButton from '../components/AuthButton.vue'
import SpamHint from '../components/SpamHint.vue'
import AuthLayout from '../components/AuthLayout.vue'
import { ApiOffline, ApiProblem, apiFetch } from '../services/api'
import { getPendingSession, pendingAccountRequest } from '../services/session'
import { emailTokenFromLocation, isAlreadyVerified, verifyEmailToken } from '../services/verify-email'

type Screen = 'ready' | 'working' | 'done' | 'already' | 'newer' | 'invalid' | 'offline' | 'server' | 'taken'

const headings: Record<Screen, string> = {
  ready: 'Confirm your email',
  working: 'Confirming your email',
  done: 'Your email is verified',
  already: 'Your email is verified',
  newer: 'This link is an older one',
  invalid: "That link didn't work",
  offline: "You're offline",
  server: 'Something went wrong on our side',
  taken: 'That address is already in use'
}
// Kept for a reload of this tab only (never in the URL), until the link is used or refused, or the page is left.
const STORED = 'muon-verify-email-token'
function storedToken (): string {
  try { return emailTokenFromLocation(`#token=${window.sessionStorage.getItem(STORED) ?? ''}`) } catch { return '' }
}
function keepToken (value: string) {
  try {
    if (value) window.sessionStorage.setItem(STORED, value)
    else window.sessionStorage.removeItem(STORED)
  } catch { /* storage blocked: a reload then needs the mail link again */ }
}
const offlineCopy = "You're offline. Check your connection and try again."

export default defineComponent({
  name: 'VerifyEmail',
  components: { AuthButton, AuthLayout, SpamHint },
  setup () {
    const vm = getCurrentInstance()!.proxy
    let token = emailTokenFromLocation(window.location.hash) || storedToken()
    if (token) keepToken(token)
    // Out of the address bar, the history and any screenshot, at once.
    if (window.location.hash || window.location.search) {
      window.history.replaceState(null, '', window.location.pathname)
    }

    const screen = ref<Screen>(token ? 'ready' : 'invalid')
    const confirmed = ref('')
    const signedOut = ref(false)
    const resending = ref(false)
    const resent = ref(false)
    // Only a browser still holding the sign-up session (page memory) can ask for a new link.
    const canResend = ref(!!getPendingSession())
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
        keepToken('')
        if (!mounted) return
        confirmed.value = answer.email
        signedOut.value = answer.signedOut
        screen.value = answer.already ? 'already' : 'done'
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
            keepToken('')
            screen.value = 'taken'
          } else {
            // 400/401/410: a spent, expired or unknown link.
            token = ''
            keepToken('')
            // A newer mail replaced this link, and the address is still to be confirmed (KAN-12643).
            screen.value = error instanceof ApiProblem && error.ext.replaced === true ? 'newer' : 'invalid'
          }
        }
      }
    }

    // Loading the page never uses the link: mail scanners open links, and a link works once (KAN-12420).
    onMounted(() => {
      document.title = 'Confirm your email · MUON3D'
    })
    onBeforeUnmount(() => {
      mounted = false
      token = ''
      keepToken('')
    })

    async function resend () {
      const current = getPendingSession()
      if (!current || resending.value) return
      resending.value = true
      try {
        const result = await apiFetch<{ already_verified?: boolean }>('/v1/me/email/verify-resend', { method: 'POST', ...pendingAccountRequest(current) })
        if (!mounted) return
        if (result?.already_verified) screen.value = 'already'
        else resent.value = true
      } catch (error) {
        if (!mounted) return
        // Otherwise not signed in any more, or limited: sign in to ask from the account.
        if (isAlreadyVerified(error)) screen.value = 'already'
        else canResend.value = false
      } finally {
        resending.value = false
      }
    }

    // `/` finds out who is here: opening `/signin` would sign a signed-in person out first.
    function next () {
      // The redirect from `/` rejects the push; where it ends up is right.
      vm.$router.push('/')?.catch(() => {})
    }

    return { canResend, confirmed, headings, next, offlineCopy, resend, resending, resent, retry: run, run, screen, signedOut }
  }
})
</script>
