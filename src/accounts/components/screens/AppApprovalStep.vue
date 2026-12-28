<template>
  <AuthScreens
    ref="screens"
    v-slot="{ screen }"
    initial-screen="wait"
    :track-history="false"
    @screen-change="updateScene"
  >
    <span
      v-if="screen === 'done'"
      class="approval-check"
    ><AIcon
      name="check"
      :size="28"
    /></span>
    <BackButton
      v-else
      @click="screen === 'other' ? wait() : leave('cancel')"
    />
    <h1
      ref="title"
      tabindex="-1"
      class="auth-h1"
    >
      {{ headings[screen] }}
    </h1>
    <AccountChip
      :email="email"
      @change="leave('change')"
    />
    <template v-if="screen === 'done'">
      <p class="auth-text">
        Approved on your {{ offer.device }}{{ approvedTime ? ' at ' + approvedTime : '' }}.
        Signing you in to {{ client === 'Control' ? 'Muon Control' : client }}{{ offer.browser ? ' from ' + offer.browser : '' }}.
      </p>
      <AuthButton
        :disabled="finished"
        @click="continueSignIn"
      >
        Continue to {{ client }}
      </AuthButton>
      <p class="auth-text auth-small">
        Review this sign-in in <a
          class="auth-link"
          href="/account/sessions"
        >Devices &amp; sessions</a>.
        Not you? <a
          class="auth-link"
          href="/account/sessions#sign-out"
        >Sign out everywhere else</a>
      </p>
    </template>
    <template v-else-if="screen === 'other'">
      <p class="auth-text">
        Pick any second step you have set up.
      </p>
      <div class="approval-options">
        <button
          v-for="method in methods"
          :key="method.id"
          type="button"
          class="approval-method"
          :disabled="sending"
          @click="choose(method.id)"
        >
          <AIcon :name="method.icon" />
          <span>
            <b>{{ method.label }}</b>
            {{ method.note }}
          </span>
          <span v-if="method.id === 'phone'">Send again</span>
          <span
            v-else
            aria-hidden="true"
          >›</span>
        </button>
      </div>
      <p class="auth-text auth-small">
        Lost your phone? Use a recovery code, or <a
          class="auth-link"
          :href="help"
        >start account recovery</a>.
      </p>
    </template>
    <template v-else>
      <InlineAlert
        v-if="error"
        variant="danger"
      >
        {{ error }}
      </InlineAlert>
      <template v-else-if="!sending">
        <p class="auth-text">
          We sent a request to the MUON3D app on your {{ offer.device }}. Open it and tap the number below.
        </p>
        <div class="approval-number">
          <small>Tap this number in the app</small>
          <b>{{ offer.number }}</b>
        </div>
        <div class="approval-status">
          <span
            class="approval-spinner"
            aria-hidden="true"
          />
          <span>
            <b role="status">Waiting for approval</b>
            {{ offer.sentAt ? 'Sent ' + timeOfDay(offer.sentAt) + ' · the' : 'The' }} request expires in
            <Countdown
              :key="offer.number"
              :retry-after-s="seconds"
            />
          </span>
        </div>
      </template>
      <AuthButton
        v-if="denied"
        @click="leave('change')"
      >
        Back to sign-in
      </AuthButton>
      <template v-else>
        <AuthButton
          variant="secondary"
          :loading="sending"
          @click="resend"
        >
          Send the request again
        </AuthButton>
        <AuthButton
          class="approval-alternative auth-small"
          variant="link"
          @click="other"
        >
          Use another way
        </AuthButton>
      </template>
    </template>
    <slot />
  </AuthScreens>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, onMounted, ref, type PropType } from 'vue'
import { checkApproval, resendApproval, timeOfDay, type AppApproval } from '../../services/app-approval'
import { HELP_URL } from '../../services/links'
import { MFA_TOKEN_LIFETIME_S, type SignInSession } from '../../services/session'
import AIcon from '../../ui/AIcon.vue'
import AccountChip from '../AccountChip.vue'
import AuthButton from '../AuthButton.vue'
import AuthScreens from '../AuthScreens.vue'
import BackButton from '../BackButton.vue'
import Countdown from '../Countdown.vue'
import InlineAlert from '../InlineAlert.vue'

const headings: Record<string, string> = {
  wait: 'Approve on your phone',
  other: 'Use another way',
  done: 'Approved on your phone'
}

export default defineComponent({
  name: 'AppApprovalStep',
  components: { AIcon, AccountChip, AuthButton, AuthScreens, BackButton, Countdown, InlineAlert },
  props: {
    mfaToken: { type: String, required: true },
    receivedAt: { type: Number, required: true },
    approval: { type: Object as PropType<AppApproval>, required: true },
    email: { type: String, required: true },
    client: { type: String, required: true }
  },
  emits: ['scene', 'passkey', 'fallback', 'change', 'cancel', 'back', 'done'],
  setup (props, { emit }) {
    const screens = ref<InstanceType<typeof AuthScreens>>()
    const title = ref<HTMLElement>()
    const offer = ref(props.approval)
    const deadline = props.receivedAt + MFA_TOKEN_LIFETIME_S * 1000
    const seconds = ref(0)
    const error = ref('')
    const denied = ref(false)
    const finished = ref(false)
    const sending = ref(false)
    const approvedTime = ref('')
    const methods = computed(() => [
      { id: 'phone', icon: 'smartphone', label: 'Approve in the MUON3D app', note: 'Recommended · A number to match, on your ' + offer.value.device },
      ...(offer.value.passkey && window.PublicKeyCredential
        ? [{ id: 'passkey', icon: 'key-round', label: 'Passkey', note: 'Fingerprint, face or screen lock' }]
        : []),
      { id: 'code', icon: 'shield', label: 'Authenticator app code', note: '6 digits from your authenticator app' },
      { id: 'recovery', icon: 'lock', label: 'Recovery code', note: 'One of the codes you saved' }
    ])
    let session: SignInSession | undefined
    let controller: AbortController | undefined
    let timer: number
    let expiry: number

    function updateScene (screen: string) {
      document.title = headings[screen] + ' · MUON3D'
      emit('scene', screen === 'done' ? 'done' : screen === 'other' ? 'choose' : 'code')
    }

    function stop () {
      controller?.abort()
      window.clearTimeout(timer)
      window.clearTimeout(expiry)
      sending.value = false
    }

    function fail (message: string) {
      stop()
      error.value = message
    }

    function expire () {
      fail('The request expired. Send it again or use another way.')
    }

    async function poll (signal: AbortSignal) {
      if (signal.aborted) return
      if (Date.now() >= offer.value.expiresAt) return expire()
      try {
        const result = await checkApproval(props.mfaToken, signal)
        if (signal.aborted) return
        if (Date.now() >= Math.min(deadline, offer.value.expiresAt) || result === 'expired') return expire()
        if (result === 'pending') {
          timer = window.setTimeout(() => poll(signal), 3000)
          return
        }
        if (result === 'denied') {
          denied.value = true
          return fail('Sign-in denied. Start again to sign in.')
        }
        stop()
        session = result.session
        approvedTime.value = result.approvedAt ? timeOfDay(result.approvedAt) : ''
        screens.value?.show('done')
      } catch {
        if (!signal.aborted) fail('We couldn’t check the request. Send it again or use another way.')
      }
    }

    function wait () {
      stop()
      screens.value?.show('wait', 'back')
      const remaining = Math.min(deadline, offer.value.expiresAt) - Date.now()
      if (remaining <= 0) return expire()
      error.value = ''
      seconds.value = remaining / 1000
      controller = new AbortController()
      const { signal } = controller
      expiry = window.setTimeout(expire, remaining)
      timer = window.setTimeout(() => poll(signal), 1500)
    }

    async function resend () {
      if (sending.value || denied.value || session) return
      stop()
      if (Date.now() >= deadline) return emit('back', { reason: 'took_long' })
      screens.value?.show('wait', 'back')
      error.value = ''
      sending.value = true
      controller = new AbortController()
      const { signal } = controller
      expiry = window.setTimeout(expire, deadline - Date.now())
      try {
        const next = await resendApproval(props.mfaToken, signal)
        if (signal.aborted) return
        offer.value = next
        wait()
      } catch {
        if (!signal.aborted) fail('We couldn’t send another request. Try again or use another way.')
      }
    }

    function other () {
      stop()
      screens.value?.show('other')
    }

    function choose (method: string) {
      if (method === 'phone') return resend()
      if (method === 'passkey') return emit('passkey')
      emit('fallback', method)
    }

    function leave (action: 'cancel' | 'change') {
      stop()
      session = undefined
      emit(action)
    }

    function continueSignIn () {
      if (finished.value || !session) return
      finished.value = true
      emit('done', session)
      session = undefined
    }

    function clear () {
      stop()
      session = undefined
    }

    onMounted(() => {
      updateScene('wait')
      title.value?.focus()
      wait()
      window.addEventListener('pagehide', clear)
    })
    onBeforeUnmount(() => {
      clear()
      window.removeEventListener('pagehide', clear)
    })

    return {
      screens,
      title,
      headings,
      offer,
      approvedTime,
      error,
      denied,
      finished,
      sending,
      seconds,
      methods,
      updateScene,
      wait,
      other,
      choose,
      leave,
      continueSignIn,
      resend,
      timeOfDay,
      help: HELP_URL
    }
  }
})
</script>

<style scoped>
.approval-number {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 16px 18px 14px;
  border: 1.5px solid color-mix(in srgb, var(--m3d-accent) 55%, transparent);
  border-radius: 22px;
  background: color-mix(in srgb, var(--m3d-accent) 9%, var(--m3d-surface));
}

.approval-number small {
  font-size: 12.5px;
  color: var(--m3d-text-muted);
}

.approval-number b {
  padding-left: 0.1em;
  font: 600 60px / 1.1 var(--m3d-font-mono);
  letter-spacing: 0.1em;
}

.approval-status,
.approval-method {
  display: flex;
  gap: 12px;
  align-items: center;
  color: var(--m3d-text-muted);
  font: 400 13px / 18px var(--m3d-font-sans);
  overflow-wrap: anywhere;
}

.approval-status b,
.approval-method b {
  display: block;
  color: var(--m3d-text);
  font-weight: 600;
}

.approval-spinner {
  flex: none;
  width: 20px;
  height: 20px;
  border: 2.5px solid var(--m3d-border-strong);
  border-top-color: var(--m3d-accent);
  border-radius: 50%;
}

@media (prefers-reduced-motion: no-preference) {
  .approval-spinner {
    animation: waiting 1s linear infinite;
  }
}

@keyframes waiting {
  to { transform: rotate(1turn); }
}

.approval-alternative {
  align-self: flex-start;
}

.approval-options {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.approval-method {
  padding: 14px;
  border: 0;
  border-radius: 18px;
  background: var(--m3d-surface);
  text-align: left;
  cursor: pointer;
}

.approval-method:hover {
  background: var(--m3d-fill);
}

.approval-method b {
  font-size: 14px;
}

.approval-method svg,
.approval-method span:last-child {
  flex: none;
  color: var(--m3d-accent-text);
}

.approval-method span:last-child {
  margin-left: auto;
  font-weight: 600;
}

.approval-method [aria-hidden=true]:last-child {
  font-size: 20px;
}

.approval-check {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: var(--m3d-accent);
  color: var(--m3d-on-accent);
}
</style>
