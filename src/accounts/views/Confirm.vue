<template>
  <AuthLayout art="gate">
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      {{ heading }}
    </h1>
    <template v-if="mode === 'mismatch'">
      <AButton
        :href="home"
        variant="primary"
      >
        Try again
      </AButton>
    </template>
    <template v-else-if="context && (mode === 'fresh' || mode === 'passkey' || mode === 'stale')">
      <p class="auth-text">
        {{ context.account.display_name }} ({{ context.account.email }})
      </p>
      <template v-if="mode === 'fresh'">
        <AuthButton
          v-if="target"
          @click="continueToApp"
        >
          Continue
        </AuthButton>
        <AButton
          v-else
          :href="home"
          variant="primary"
        >
          Start again
        </AButton>
      </template>
      <template v-else-if="!context.has_passkey">
        <p class="auth-text">
          Add a passkey to your account first.
        </p>
        <router-link
          class="auth-link"
          to="/account/security"
        >
          Open Security
        </router-link>
      </template>
      <template v-else>
        <InlineAlert
          v-if="issue"
          variant="danger"
        >
          {{ issue }}
        </InlineAlert>
        <AuthButton
          :loading="busy"
          :disabled="busy"
          @click="confirmPasskey"
        >
          Confirm with your passkey
        </AuthButton>
      </template>
      <router-link
        class="auth-link"
        :to="signIn"
      >
        Not you? Use another account
      </router-link>
    </template>
  </AuthLayout>
</template>

<script lang="ts">
import { computed, defineComponent, getCurrentInstance, onBeforeUnmount, onMounted, ref, watchEffect } from 'vue'
import { cancelledPasskey, passkeysSupported } from '@/services/account/webauthn'
import AuthButton from '../components/AuthButton.vue'
import AuthLayout from '../components/AuthLayout.vue'
import InlineAlert from '../components/InlineAlert.vue'
import { ApiProblem } from '../services/api'
import { ADMIN_HOME, getConfirmContext, type ConfirmContext } from '../services/confirm'
import { signInWithPasskey } from '../services/passkey'
import { confirmReturn } from '../services/return'
import { keepPendingSession, retryHandoff } from '../services/session'
import AButton from '../ui/AButton.vue'

const OPENED_KEY = 'muon3d.confirm.opened'
const OPEN_AGAIN_MS = 60_000

const waitCopy = 'Wait a moment and try again.'
const headings = {
  loading: 'Checking your sign-in…',
  incomplete: "That link isn't complete",
  limited: waitCopy,
  failed: "We couldn't check your sign-in",
  mismatch: "Sign-in didn't finish",
  passkey: 'Confirm with your passkey',
  stale: 'Your passkey sign-in is too old'
}

export default defineComponent({
  name: 'StaffConfirm',
  components: { AButton, AuthButton, AuthLayout, InlineAlert },
  setup () {
    const vm = getCurrentInstance()!.proxy
    const query = vm.$route.query
    const client = typeof query.client === 'string' ? query.client : ''
    const target = confirmReturn(query)
    const mismatch = query.error === 'login_state_mismatch'
    const signIn = { path: '/signin', query: { client, ...(target ? { return: target } : {}) } }
    const context = ref<ConfirmContext>()
    const mode = ref<keyof typeof headings | 'fresh'>('loading')
    const heading = computed(() => mode.value === 'fresh'
      ? `Continue to ${context.value?.client.label}`
      : headings[mode.value])
    const home = computed(() => context.value?.client.home_uri || ADMIN_HOME)
    const busy = ref(false)
    const issue = ref('')
    const controller = new AbortController()
    const { signal } = controller

    watchEffect(() => { document.title = heading.value + ' · MUON3D' })
    onBeforeUnmount(() => controller.abort())
    onMounted(async () => {
      if (!client) {
        mode.value = mismatch ? 'mismatch' : 'incomplete'
        return
      }
      try {
        const result = await getConfirmContext(client, signal)
        if (signal.aborted) return
        context.value = result
        if (mismatch) mode.value = 'mismatch'
        else if (!result.staff) await vm.$router.replace({ path: '/staff-only', query: { from: client } })
        else if (query.error === 'stale_passkey') mode.value = 'stale'
        else {
          mode.value = result.passkey_fresh ? 'fresh' : 'passkey'
          if (mode.value === 'passkey' && result.has_passkey && target && lookedAt() && passkeysSupported() && firstArrival()) void confirmPasskey()
        }
      } catch (error) {
        if (signal.aborted) return
        if (mismatch) mode.value = 'mismatch'
        else if (error instanceof ApiProblem && error.status === 401 && error.code === 'no_session') {
          await vm.$router.replace(signIn)
        } else if (error instanceof ApiProblem && error.status === 400 && error.code === 'unknown_client') {
          mode.value = 'incomplete'
        } else if (error instanceof ApiProblem && error.status === 429) mode.value = 'limited'
        else mode.value = 'failed'
      }
    })

    // KAN-13150: people come here from an app where they pressed "Confirm with passkey", so the browser's sheet opens at once:
    // one press, not two. A browser that wants a press on this page refuses, and the button is there for it.
    // Never in a tab that nobody is looking at.
    function lookedAt () {
      return document.visibilityState === 'visible' && document.hasFocus()
    }

    // Once a minute in each tab: somebody who is sent back here right after the sheet decides for themselves whether to go on.
    function firstArrival () {
      const now = Date.now()
      try {
        const last = Number(sessionStorage.getItem(OPENED_KEY))
        if (last > 0 && now >= last && now - last < OPEN_AGAIN_MS) return false
        sessionStorage.setItem(OPENED_KEY, String(now))
        return true
      } catch {
        return false // without storage nobody can tell, so the button it is
      }
    }

    function continueToApp () {
      if (target) window.location.assign(target)
    }

    async function confirmPasskey () {
      if (busy.value) return
      if (!passkeysSupported()) {
        issue.value = "This browser doesn't support passkeys."
        return
      }
      busy.value = true
      issue.value = ''
      try {
        const session = await signInWithPasskey(signal)
        if (signal.aborted) return
        keepPendingSession(session, 'passkey')
        // An error callback can arrive without an OAuth request to resume. After
        // handoff a fresh visit offers to start again from the app's home.
        await retryHandoff({
          next: target ?? '/confirm?' + new URLSearchParams({ client }),
          active: () => !signal.aborted,
          go: url => window.location.assign(url)
        })
      } catch (error) {
        if (signal.aborted || cancelledPasskey(error)) return
        issue.value = error instanceof ApiProblem && error.status === 429
          ? waitCopy
          : "We couldn't confirm your passkey. Try again."
      } finally {
        busy.value = false
      }
    }

    return { busy, confirmPasskey, context, continueToApp, heading, home, issue, mode, signIn, target }
  }
})
</script>
