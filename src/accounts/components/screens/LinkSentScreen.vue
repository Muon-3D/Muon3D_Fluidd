<template>
  <div class="link-sent">
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      {{ otherDevice ? 'Signed in on another device' : 'Check your email' }}
    </h1>
    <AccountChip
      :email="email"
      @change="$emit('change')"
    />
    <p class="auth-text">
      {{ otherDevice
        ? 'Enter the code from the email to sign in here too.'
        : 'We sent a sign-in link and a 6-digit code. The link works once, for 15 minutes.' }}
    </p>
    <CodeBoxes
      :error="codeError"
      :rejection-count="rejections"
      :loading="busy || cancelled"
      @complete="submit"
    />
    <InlineAlert
      v-if="issue"
      :variant="issue.kind === 'limited' || issue.kind === 'warning' ? 'warning' : 'danger'"
      :code="'code' in issue ? issue.code : undefined"
      :request-id="'requestId' in issue ? issue.requestId || undefined : undefined"
    >
      <template v-if="issue.kind === 'warning'">
        {{ issue.text }}
      </template>
      <template v-else-if="issue.kind === 'offline'">
        You're offline. Check your connection and try again.
      </template>
      <template v-else-if="issue.kind === 'suspended'">
        This account is suspended. Contact us through <a
          class="auth-link"
          :href="help"
        >Help</a>.
      </template>
      <template v-else>
        Something went wrong on our side. Try again.
      </template>
    </InlineAlert>
    <p
      v-if="resent"
      class="auth-text"
      role="status"
    >
      We've sent a new link and code.
    </p>
    <template v-if="!otherDevice">
      <a
        v-if="mail"
        class="link-sent__mail"
        :href="mail.url"
        target="_blank"
        rel="noopener"
      >{{ mail.label }}<span class="auth-visually-hidden"> (opens in a new tab)</span></a>
      <AuthButton
        variant="secondary"
        :disabled="waiting || busy"
        :loading="resending"
        :aria-describedby="waiting ? 'link-resend-wait' : undefined"
        @click="resend"
      >
        <template v-if="waiting">
          Resend in <span id="link-resend-wait"><Countdown
            :key="waitKey"
            :retry-after-s="waitSeconds"
            @done="waiting = false"
          /></span>
        </template>
        <template v-else>
          Send again
        </template>
      </AuthButton>
    </template>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, onMounted, ref, type PropType } from 'vue'
import AccountChip from '../AccountChip.vue'
import AuthButton from '../AuthButton.vue'
import CodeBoxes from '../CodeBoxes.vue'
import Countdown from '../Countdown.vue'
import InlineAlert from '../InlineAlert.vue'
import { ApiProblem } from '../../services/api'
import { HELP_URL } from '../../services/links'
import {
  LINK_POLL_MAX_MS, LINK_POLL_MS, LINK_RESEND_WAIT_S, linkStatus, redeemCode, requestLink,
  type LinkRequest, type LinkState
} from '../../services/magic-link'
import { mailAppFor } from '../../services/mail-apps'
import { signInIssue, type AuthIssue, type SignInSession } from '../../services/session'

type Issue = AuthIssue | { kind: 'warning', text: string }

export default defineComponent({
  name: 'LinkSentScreen',
  components: { AccountChip, AuthButton, CodeBoxes, Countdown, InlineAlert },
  props: {
    email: { type: String, required: true },
    request: { type: Object as PropType<LinkRequest>, required: true },
    clientId: { type: String, default: '' },
    continuePath: { type: String, default: '' }
  },
  emits: {
    change: () => true,
    session: (session: SignInSession) => typeof session.token === 'string',
    mfa: (token: string) => typeof token === 'string',
    limit: (seconds: number) => typeof seconds === 'number'
  },
  setup (props, { emit }) {
    const current = ref<LinkRequest>(props.request)
    const otherDevice = ref(false)
    const cancelled = ref(false)
    const codeError = ref('')
    const rejections = ref(0)
    const busy = ref(false)
    const resending = ref(false)
    const resent = ref(false)
    const issue = ref<Issue | null>(null)
    const waiting = ref(true)
    const waitSeconds = ref(LINK_RESEND_WAIT_S)
    const waitKey = ref(0)
    const mail = computed(() => mailAppFor(props.email))
    let pollTimer: number | undefined
    let pollStarted = 0
    let polling: AbortController | undefined
    let mounted = true
    let stopped = false

    function reject (message: string) {
      codeError.value = message
      rejections.value++
    }

    function startWait (seconds = LINK_RESEND_WAIT_S) {
      waitSeconds.value = seconds
      waitKey.value++
      waiting.value = true
    }

    function stopPolling () {
      stopped = true
      window.clearTimeout(pollTimer)
      polling?.abort()
    }

    function onState (state: LinkState) {
      if (state === 'used') {
        otherDevice.value = true
        stopPolling()
      } else if (state === 'cancelled') {
        cancelled.value = true
        waiting.value = false
        issue.value = { kind: 'warning', text: 'This sign-in was cancelled from the email.' }
        stopPolling()
      } else if (state === 'expired') {
        markExpired()
      }
    }

    function markExpired () {
      waiting.value = false
      issue.value = { kind: 'warning', text: 'This code has expired.' }
      stopPolling()
    }

    function schedule () {
      window.clearTimeout(pollTimer)
      if (stopped || !mounted) return
      pollTimer = window.setTimeout(poll, LINK_POLL_MS)
    }

    async function poll () {
      if (stopped || !mounted) return
      if (Date.now() - pollStarted > LINK_POLL_MAX_MS) return stopPolling()
      if (document.visibilityState !== 'visible' || !current.value.pollProof) return schedule()
      const asked = current.value
      polling = new AbortController()
      try {
        const state = await linkStatus(asked, polling.signal)
        if (asked === current.value && mounted) onState(state)
      } catch { /* a missed poll is retried; the code still works */ }
      schedule()
    }

    function onVisible () {
      if (document.visibilityState === 'visible' && !stopped) schedule()
    }

    onMounted(() => {
      pollStarted = Date.now()
      document.addEventListener('visibilitychange', onVisible)
      schedule()
    })
    onBeforeUnmount(() => {
      mounted = false
      stopPolling()
      document.removeEventListener('visibilitychange', onVisible)
    })

    async function submit (code: string) {
      if (busy.value || cancelled.value) return
      busy.value = true
      codeError.value = ''
      issue.value = null
      try {
        const answer = await redeemCode(current.value.requestId, code, current.value.pollProof)
        if (!mounted) return
        stopPolling()
        if (answer.kind === 'mfa') emit('mfa', answer.token)
        else emit('session', answer.session)
      } catch (error) {
        if (!mounted) return
        if (error instanceof ApiProblem && error.status === 429) {
          emit('limit', error.retryAfterS ?? 60)
        } else if (error instanceof ApiProblem && error.status === 401) {
          // The console says why for a live request (KAN-9554, muon-link-cloud#251): key on `code`, not the status.
          if (error.code === 'magic_code_burned') {
            reject("That code can't be used any more. Send a new one.")
            waiting.value = false
            stopPolling()
          } else if (error.code === 'code_invalid') {
            reject("That code didn't work. Check it and try again.")
          } else {
            // The one plain refusal: the request is no longer live (expired, spent or replaced).
            markExpired()
          }
        } else {
          issue.value = signInIssue(error, false)
        }
      } finally {
        busy.value = false
      }
    }

    async function resend () {
      if (waiting.value && !cancelled.value) return
      if (resending.value) return
      resending.value = true
      issue.value = null
      resent.value = false
      codeError.value = ''
      try {
        const next = await requestLink(props.email, props.clientId || null, props.continuePath || undefined)
        if (!mounted) return
        current.value = next
        cancelled.value = false
        resent.value = true
        startWait()
        stopped = false
        pollStarted = Date.now()
        schedule()
      } catch (error) {
        if (!mounted) return
        if (error instanceof ApiProblem && error.status === 429) emit('limit', error.retryAfterS ?? 60)
        else issue.value = signInIssue(error, false)
      } finally {
        resending.value = false
      }
    }

    return {
      busy,
      cancelled,
      codeError,
      help: HELP_URL,
      issue,
      mail,
      otherDevice,
      rejections,
      resend,
      resending,
      resent,
      submit,
      waiting,
      waitKey,
      waitSeconds
    }
  }
})
</script>

<style scoped>
.link-sent {
  display: flex;
  flex-direction: column;
  gap: var(--auth-gap, 16px);
}

.link-sent__mail {
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  height: 48px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-fill);
  color: var(--m3d-text);
  font: 600 14px var(--m3d-font-sans);
  text-decoration: none;
}

.link-sent__mail:hover {
  background: var(--m3d-fill-strong);
}
</style>
