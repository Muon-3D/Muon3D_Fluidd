<template>
  <AuthScreens
    v-if="waiting && approval"
    key="approval"
    initial-screen="approval"
    :track-history="false"
  >
    <BackButton
      :disabled="finished"
      @click="cancelApproval"
    />
    <h1
      ref="prompt"
      class="auth-h1"
      tabindex="-1"
    >
      Check your Muon3D app
    </h1>
    <InlineAlert
      v-if="approvalError"
      variant="danger"
    >
      {{ approvalError }}
    </InlineAlert>
    <p
      v-else-if="finished"
      role="status"
    >
      Sign-in approved.
    </p>
    <template v-else>
      <p class="auth-text">
        Choose this number in the app to approve your sign-in.
      </p>
      <strong class="auth-h1">{{ approval.number }}</strong>
    </template>
    <AuthButton
      v-if="denied"
      @click="cancelApproval"
    >
      Back to sign in
    </AuthButton>
    <AuthButton
      v-else-if="!finished"
      variant="secondary"
      @click="fallback"
    >
      Use another way
    </AuthButton>
    <slot name="feedback" />
  </AuthScreens>
  <AuthScreens
    v-else
    v-slot="{ screen, show, back }"
    initial-screen="code"
    history-key="accountsTwoStep"
    :track-history="insideSignIn"
    :focus-inputs="desktop && !focusHeadingNext"
    @screen-change="setScreen"
  >
    <BackButton
      :disabled="busy || finished"
      @click="screen === 'recovery' ? back('code') : $emit('cancel')"
    />
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      {{ heading(screen) }}
    </h1>
    <fieldset
      class="two-step-chip"
      :disabled="busy"
    >
      <AccountChip
        :email="email || maskedEmail"
        :masked="!!maskedEmail"
        @change="$emit('change')"
      />
    </fieldset>
    <p
      v-if="screen === 'code'"
      class="auth-text"
    >
      Open your authenticator app and type the 6-digit code for MUON3D.
    </p>
    <form
      class="two-step-form"
      @submit.prevent="submit(screen === 'code' ? code : recovery)"
    >
      <CodeBoxes
        v-if="screen === 'code'"
        ref="boxes"
        :error="fieldError"
        :rejection-count="rejections"
        :loading="busy || finished"
        @complete="complete"
      />
      <AuthField
        v-else
        id="accounts-recovery-code"
        v-model="recovery"
        label="Recovery code"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        :error="fieldError"
        :disabled="busy || finished"
      />
      <InlineAlert
        v-if="issue"
        :variant="issue.kind === 'limited' ? 'warning' : 'danger'"
        :code="issue.code"
        :request-id="issue.requestId || undefined"
      >
        <template v-if="issue.kind === 'limited'">
          Too many tries. Try again in <Countdown
            :key="limits"
            :retry-after-s="issue.seconds"
            @done="issue = null"
          />, or use another way.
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
      <slot name="feedback" />
      <AuthButton
        type="submit"
        :disabled="busy || finished || limited || (screen === 'code' && code.length !== 6)"
        :loading="busy"
      >
        Verify
      </AuthButton>
    </form>
    <AuthButton
      variant="link"
      class="two-step-switch auth-small"
      :disabled="busy || finished"
      @click="screen === 'code' ? show('recovery') : back('code')"
    >
      {{ screen === 'code' ? 'Use a recovery code' : 'Use your authenticator app instead' }}
    </AuthButton>
    <AuthButton
      v-if="approval"
      variant="link"
      :disabled="busy || finished"
      @click="$emit('change')"
    >
      Sign in with a passkey or email instead
    </AuthButton>
  </AuthScreens>
</template>

<script lang="ts">
import { computed, defineComponent, inject, nextTick, onBeforeUnmount, onMounted, ref, type InjectionKey, type PropType, type Ref } from 'vue'
import { checkApproval, type AppApproval } from '../../services/app-approval'
import AccountChip from '../AccountChip.vue'
import AuthButton from '../AuthButton.vue'
import AuthField from '../AuthField.vue'
import AuthScreens from '../AuthScreens.vue'
import BackButton from '../BackButton.vue'
import CodeBoxes from '../CodeBoxes.vue'
import Countdown from '../Countdown.vue'
import InlineAlert from '../InlineAlert.vue'
import { ApiProblem } from '../../services/api'
import { HELP_URL } from '../../services/links'
import { createMfaAttempt, signInIssue, type AuthIssue, type MfaBack, type SignInMethod, type SignInSession } from '../../services/session'

export const signInFocus: InjectionKey<Ref<boolean>> = Symbol('SignIn focus')

type Origin = 'password' | 'link' | 'provider'

function heading (screen: string) {
  return screen === 'code' ? 'Enter your code' : 'Enter a recovery code'
}

export default defineComponent({
  name: 'TwoStepScreen',
  components: { AccountChip, AuthButton, AuthField, AuthScreens, BackButton, CodeBoxes, Countdown, InlineAlert },
  props: {
    approval: { type: Object as PropType<AppApproval>, default: undefined },
    mfaToken: { type: String, required: true },
    method: { type: String as PropType<SignInMethod>, required: true },
    origin: { type: String as PropType<Origin>, required: true },
    email: { type: String, default: '' },
    maskedEmail: { type: String, default: '' },
    receivedAt: { type: Number, required: true }
  },
  emits: {
    done: (session: SignInSession) => typeof session.token === 'string',
    back: (detail: MfaBack) => detail.reason === 'took_long' || detail.reason === 'too_many_codes',
    cancel: () => true,
    change: () => true
  },
  setup (props, { emit }) {
    const signInDesktop = inject(signInFocus, null)
    const desktop = signInDesktop ?? ref(false)
    const focusHeadingNext = ref(false)
    const boxes = ref<InstanceType<typeof CodeBoxes>>()
    const code = ref('')
    const recovery = ref('')
    const fieldError = ref('')
    const issue = ref<AuthIssue | null>(null)
    const busy = ref(false)
    const finished = ref(false)
    const limits = ref(0)
    const rejections = ref(0)
    const limited = computed(() => issue.value?.kind === 'limited')
    const attempt = createMfaAttempt(props.receivedAt)
    let screen = 'code'
    let current = true
    let retryDeadline = 0

    const waiting = ref(!!props.approval)
    const approvalError = ref('')
    const denied = ref(false)
    const prompt = ref<HTMLElement>()
    let timer: number
    let expiry: number
    const controller = new AbortController()

    function stopApproval () {
      controller.abort()
      window.clearTimeout(timer)
      window.clearTimeout(expiry)
    }

    function cancelApproval () {
      stopApproval()
      emit('cancel')
    }

    function fallback () {
      if (denied.value || finished.value) return
      stopApproval()
      waiting.value = false
      nextTick(() => boxes.value?.focusBox(0))
      document.title = heading('code') + ' · MUON3D'
    }

    function expire () {
      stopApproval()
      approvalError.value = 'The request expired. Use another way to sign in.'
    }

    async function poll () {
      if (!props.approval || controller.signal.aborted) return
      if (Date.now() >= props.approval.expiresAt) return expire()
      try {
        const result = await checkApproval(props.mfaToken, controller.signal)
        if (controller.signal.aborted) return
        if (Date.now() >= props.approval.expiresAt || result === 'expired') return expire()
        if (result === 'pending') {
          timer = window.setTimeout(poll, 3000)
          return
        }
        stopApproval()
        if (result === 'denied') {
          denied.value = true
          approvalError.value = 'Sign-in denied. Start again to sign in.'
        } else {
          finished.value = true
          emit('done', result)
        }
      } catch {
        if (controller.signal.aborted) return
        stopApproval()
        approvalError.value = 'Couldn’t reach the app. Use another way to sign in.'
      }
    }

    function setScreen (next: string, direction?: 'forward' | 'back') {
      screen = next
      focusHeadingNext.value = direction === 'back'
      code.value = ''
      recovery.value = ''
      fieldError.value = ''
      if (limited.value) {
        issue.value = { kind: 'limited', seconds: Math.max(0, (retryDeadline - Date.now()) / 1000) }
      } else issue.value = null
      document.title = heading(screen) + ' · MUON3D'
    }

    function online () {
      if (issue.value?.kind === 'offline') issue.value = null
    }

    onMounted(() => {
      if (props.approval) {
        document.title = 'Check your Muon3D app · MUON3D'
        prompt.value?.focus()
        expiry = window.setTimeout(expire, Math.max(0, props.approval.expiresAt - Date.now()))
        timer = window.setTimeout(poll, 1500)
        window.addEventListener('pagehide', stopApproval)
      } else document.title = heading(screen) + ' · MUON3D'
      if (!signInDesktop) {
        desktop.value = window.matchMedia?.('(pointer: fine) and (min-width: 1024px)').matches ?? false
        if (desktop.value) boxes.value?.focusBox(0)
      }
      window.addEventListener('online', online)
    })
    onBeforeUnmount(() => {
      stopApproval()
      window.removeEventListener('pagehide', stopApproval)
      current = false
      window.removeEventListener('online', online)
    })

    async function submit (entry: string) {
      if (busy.value || finished.value || limited.value) return
      const isCode = screen === 'code'
      const value = entry.trim()
      if (isCode && !/^\d{6}$/.test(value)) return
      if (!isCode && (value.length < 1 || value.length > 32)) {
        fieldError.value = value ? 'Enter a recovery code of 32 characters or fewer.' : 'Enter a recovery code.'
        return
      }

      busy.value = true
      issue.value = null
      fieldError.value = ''
      try {
        const result = await attempt(props.mfaToken, value)
        if (!current) return
        finished.value = true
        if ('reason' in result) emit('back', result)
        else {
          recovery.value = ''
          emit('done', result)
        }
      } catch (error) {
        if (!current || isCode !== (screen === 'code')) return
        if (error instanceof ApiProblem && error.status === 401) {
          if (isCode) {
            code.value = ''
            rejections.value++
          }
          fieldError.value = isCode
            ? "That code didn't work. Check it and try again."
            : "That recovery code didn't work. Each code works once."
        } else {
          issue.value = signInIssue(error)
          if (issue.value.kind === 'limited') {
            retryDeadline = Date.now() + issue.value.seconds * 1000
            limits.value++
          }
        }
      } finally {
        busy.value = false
      }
    }

    function complete (value: string) {
      code.value = value
      return submit(value)
    }

    return {
      waiting,
      approvalError,
      denied,
      prompt,
      cancelApproval,
      fallback,
      boxes,
      code,
      recovery,
      fieldError,
      busy,
      finished,
      issue,
      limits,
      rejections,
      limited,
      desktop,
      focusHeadingNext,
      insideSignIn: !!signInDesktop,
      heading,
      setScreen,
      submit,
      complete,
      help: HELP_URL
    }
  }
})
</script>

<style scoped>
.auth-text {
  color: color-mix(in srgb, var(--m3d-text-muted) 75%, var(--m3d-text));
}

.two-step-form {
  display: flex;
  flex-direction: column;
  gap: var(--auth-gap, 16px);
}

.two-step-chip {
  display: flex;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.two-step-switch {
  align-self: flex-start;
}
</style>
