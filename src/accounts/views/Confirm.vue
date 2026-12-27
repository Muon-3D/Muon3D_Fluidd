<template>
  <AuthLayout art="gate">
    <p
      v-if="app"
      class="staff-place"
    >
      MUON3D staff · {{ app }}
    </p>
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      {{ heading }}
    </h1>
    <StaffProgress
      v-if="app && (mode === 'fresh' || asksPasskey)"
      :app="app"
      :mode="mode"
      :context="context"
      :busy="busy"
      :ended="ended"
    />
    <template v-if="mode === 'mismatch'">
      <AButton
        :href="home"
        variant="primary"
      >
        Try again
      </AButton>
    </template>
    <template v-else-if="mode === 'limited' || mode === 'failed'">
      <AuthButton
        :disabled="checking"
        :loading="checking"
        @click="load"
      >
        Try again
      </AuthButton>
    </template>
    <template v-else-if="mode === 'fresh'">
      <AButton
        :href="home"
        variant="primary"
      >
        Continue
      </AButton>
    </template>
    <template v-else-if="asksPasskey">
      <p
        v-if="mode === 'ended'"
        class="auth-text"
      >
        {{ reason }}
      </p>
      <InlineAlert
        v-if="issue"
        variant="danger"
      >
        {{ issue }}
      </InlineAlert>
      <template v-if="context && !context.has_passkey">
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
        <AuthButton
          :loading="busy"
          :disabled="busy || leaving"
          @click="confirmPasskey"
        >
          <template #icon>
            <AIcon name="key-round" />
          </template>
          {{ mode === 'ended' ? 'Confirm with passkey' : 'Use your passkey' }}
        </AuthButton>
      </template>
      <a
        v-if="mode !== 'ended'"
        class="auth-link confirm-back"
        :href="control"
      >Cancel, back to Control</a>
    </template>
    <AuthButton
      v-if="mode === 'ended'"
      variant="quiet"
      :disabled="busy || leaving"
      :loading="leaving"
      @click="leave"
    >
      Sign out
    </AuthButton>
    <p
      v-else-if="asksPasskey || mode === 'fresh'"
      class="auth-text auth-small confirm-other"
    >
      <AuthButton
        v-if="context"
        variant="link"
        :disabled="busy"
        @click="asSomebodyElse"
      >
        Not you? Use another account
      </AuthButton>
      <router-link
        v-else
        class="auth-link"
        :to="otherWays"
      >
        Other ways to sign in
      </router-link>
    </p>
  </AuthLayout>
</template>

<script lang="ts">
import { computed, defineComponent, getCurrentInstance, nextTick, onBeforeUnmount, onMounted, ref, watchEffect } from 'vue'
import { cancelledPasskey, passkeysSupported } from '@/services/account/webauthn'
import AuthButton from '../components/AuthButton.vue'
import AuthLayout from '../components/AuthLayout.vue'
import InlineAlert from '../components/InlineAlert.vue'
import StaffProgress from '../components/StaffProgress.vue'
import { ApiProblem } from '../services/api'
import { ADMIN_HOME, endedReason, getConfirmContext, type ConfirmContext } from '../services/confirm'
import { controlOrigin } from '../services/links'
import { signInWithPasskey } from '../services/passkey'
import { confirmReturn, staffSite } from '../services/return'
import { keepPendingSession, retryHandoff, signInIssue, signOut } from '../services/session'
import AButton from '../ui/AButton.vue'
import AIcon from '../ui/AIcon.vue'

const OPENED_KEY = 'muon3d.confirm.opened'
const OPEN_AGAIN_MS = 60_000

const waitCopy = 'Wait a moment and try again.'
const headings = {
  loading: 'Checking your sign-in…',
  incomplete: "That link isn't complete",
  limited: waitCopy,
  failed: "We couldn't check your sign-in",
  mismatch: "Sign-in didn't finish",
  ended: 'Your staff session ended'
}
type Mode = keyof typeof headings | 'signin' | 'confirm' | 'stale' | 'fresh'

/** Where the page itself goes, never a script or a file: the address comes from the server's list of sites. */
const isSite = (url: string) => /^https:\/\/[^/]/.test(url)

// The one sign-in page of the staff sites (KAN-13151; storyboard 7.2, 7.3 and 8.8): Admin, Fleet and Observability send
// people here with `client` and, while a sign-in is waiting, its `return`. `ended` says that a staff session is over.
export default defineComponent({
  name: 'StaffConfirm',
  components: { AButton, AIcon, AuthButton, AuthLayout, InlineAlert, StaffProgress },
  setup () {
    const vm = getCurrentInstance()!.proxy
    const query = vm.$route.query
    const client = typeof query.client === 'string' ? query.client : ''
    const target = confirmReturn(query)
    const mismatch = query.error === 'login_state_mismatch'
    const reason = target ? null : endedReason(query.ended)
    const signIn = { path: '/signin', query: { client, ...(target ? { return: target } : {}) } }
    const otherWays = { path: '/signin', query: { ...signIn.query, other: '1' } }
    const context = ref<ConfirmContext>()
    const app = computed(() => context.value?.client.label ?? staffSite(client))
    const mode = ref<Mode>('loading')
    const heading = computed(() => {
      switch (mode.value) {
        case 'signin':
        case 'confirm':
        case 'stale': return `Confirm it's you to open ${app.value}`
        case 'fresh': return `Continue to ${app.value}`
        default: return headings[mode.value]
      }
    })
    const asksPasskey = computed(() => ['signin', 'confirm', 'stale', 'ended'].includes(mode.value))
    const home = computed(() => context.value?.client.home_uri || ADMIN_HOME)
    const checking = ref(false)
    const busy = ref(false)
    const leaving = ref(false)
    const issue = ref('')
    const controller = new AbortController()
    const { signal } = controller

    watchEffect(() => { document.title = heading.value + ' · MUON3D' })
    onBeforeUnmount(() => controller.abort())
    onMounted(load)

    async function load () {
      if (!client) {
        mode.value = mismatch ? 'mismatch' : 'incomplete'
        return
      }
      checking.value = true
      try {
        const result = await getConfirmContext(client, signal)
        if (signal.aborted) return
        context.value = result
        if (mismatch) mode.value = 'mismatch'
        else if (!result.staff) {
          // The switch-account link can resume this sign-in without putting it in the staff-only address.
          await vm.$router.replace({ name: 'StaffOnly', query: { from: client }, params: target ? { return: target } : {} })
        } else if (reason) mode.value = 'ended'
        else if (query.error === 'stale_passkey') mode.value = 'stale'
        else if (target || !result.passkey_fresh) {
          // A sign-in that waits was sent here because the site wants a newer passkey, and it may ask for less than the five
          // minutes that this page calls fresh. So it always gets one: "Continue" could lead back here.
          mode.value = 'confirm'
          const sent = target && !query.ended && !query.confirmed && !result.passkey_fresh && result.has_passkey
          if (sent && lookedAt() && passkeysSupported() && firstArrival()) confirmPasskey()
        } else if (query.confirmed === '1' && isSite(home.value)) window.location.replace(home.value)
        else mode.value = 'fresh'
      } catch (error) {
        if (signal.aborted) return
        if (mismatch) mode.value = 'mismatch'
        else if (error instanceof ApiProblem && error.status === 401 && error.code === 'no_session') {
          if (staffSite(client)) mode.value = reason ? 'ended' : 'signin'
          else await vm.$router.replace(signIn)
        } else if (error instanceof ApiProblem && error.status === 400 && error.code === 'unknown_client') {
          mode.value = 'incomplete'
        } else if (error instanceof ApiProblem && error.status === 429) mode.value = 'limited'
        else mode.value = 'failed'
      } finally {
        checking.value = false
      }
    }

    // KAN-13150: people come here from an app where they pressed "Confirm with passkey", so the browser's sheet opens at once:
    // one press, not two. A browser that wants a press on this page refuses, and the button is there for it.
    // Never in a tab that nobody is looking at, and never for somebody who is signed out: a link could bring anybody here.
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

    /** The browser offers the passkeys of every account, so this page can sign in somebody else too. */
    async function asSomebodyElse () {
      // A staff site that this page doesn't know by name: the ordinary sign-in.
      if (!staffSite(client)) return vm.$router.push(signIn)
      context.value = undefined
      issue.value = ''
      mode.value = 'signin'
      await nextTick()
      ;(vm.$el.querySelector('h1') as HTMLElement | null)?.focus()
    }

    async function leave () {
      if (busy.value || leaving.value) return
      leaving.value = true
      issue.value = ''
      try {
        await signOut()
      } catch {
        leaving.value = false
        issue.value = "We couldn't sign you out. Try again."
      }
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
        const session = await signInWithPasskey({ staff: true, signal })
        if (signal.aborted) return
        keepPendingSession(session, 'passkey')
        // Without a sign-in to go on with (a session that ended, a refused callback) the way is through this page once
        // more: signed in now, it opens the site itself, which starts its own sign-in and knows the person's place.
        await retryHandoff({
          next: target ?? '/confirm?' + new URLSearchParams({ client, confirmed: '1' }),
          active: () => !signal.aborted,
          go: url => window.location.assign(url)
        })
      } catch (error) {
        if (signal.aborted || cancelledPasskey(error)) return
        const { kind } = signInIssue(error)
        issue.value = kind === 'limited'
          ? waitCopy
          : kind === 'suspended'
            ? 'This account is suspended.'
            : kind === 'offline'
              ? "You're offline. Check your connection and try again."
              : "We couldn't confirm your passkey. Try again."
      } finally {
        busy.value = false
      }
    }

    return {
      app,
      asSomebodyElse,
      asksPasskey,
      busy,
      checking,
      confirmPasskey,
      context,
      control: controlOrigin(),
      heading,
      home,
      issue,
      ended: reason && typeof query.ended === 'string' ? query.ended : undefined,
      leave,
      leaving,
      load,
      mode,
      otherWays,
      reason
    }
  }
})
</script>

<style lang="scss" scoped>
.confirm-back {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  border-radius: var(--m3d-radius-pill);
  font-size: 14px;
  font-weight: 600;
}

.confirm-other {
  text-align: center;
}
</style>
