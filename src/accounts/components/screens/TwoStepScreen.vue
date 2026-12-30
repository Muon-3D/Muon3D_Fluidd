<template>
  <AppApprovalStep
    v-if="phone && approval"
    :approval="approval"
    :client="client"
    :email="email"
    :mfa-token="mfaToken"
    :received-at="receivedAt"
    @cancel="$emit('cancel')"
    @change="$emit('change')"
    @done="$emit('done', $event)"
    @back="$emit('back', $event)"
    @fallback="fallback"
    @passkey="$emit('passkey')"
    @scene="$emit('scene', $event)"
  >
    <slot name="feedback" />
  </AppApprovalStep>
  <AuthScreens
    v-else
    v-slot="{ screen, show, back }"
    :initial-screen="initialScreen"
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
        label="Authenticator code"
        :error="fieldError"
        :rejection-count="rejections"
        :loading="busy || finished"
        @input="code = $event"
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
      v-if="canStartPasskey"
      variant="link"
      data-tid="restart-passkey"
      :disabled="busy || finished"
      @click="$emit('passkey')"
    >
      {{ words.passkey }}
    </AuthButton>
    <a
      v-if="screen === 'recovery'"
      class="auth-link auth-small"
      :href="help"
      rel="noreferrer"
    >{{ words.help }}</a>
  </AuthScreens>
</template>

<script lang="ts">
import { computed, defineComponent, inject, nextTick, onBeforeUnmount, onMounted, ref, type InjectionKey, type PropType, type Ref } from 'vue'
import AccountChip from '../AccountChip.vue'
import AuthButton from '../AuthButton.vue'
import AuthField from '../AuthField.vue'
import AuthScreens from '../AuthScreens.vue'
import BackButton from '../BackButton.vue'
import CodeBoxes from '../CodeBoxes.vue'
import Countdown from '../Countdown.vue'
import InlineAlert from '../InlineAlert.vue'
import type { ArtStep } from '../ArtPanel.vue'
import type { AppApproval } from '../../services/app-approval'
import { phoneApprovalEnabled } from '../../services/phone-feature'
import { ApiProblem } from '../../services/api'
import { words } from '../../services/words'
import { HELP_URL } from '../../services/links'
import { createMfaAttempt, signInIssue, type AuthIssue, type MfaBack, type SignInMethod, type SignInSession } from '../../services/session'

export const signInFocus: InjectionKey<Ref<boolean>> = Symbol('SignIn focus')

type Origin = 'password' | 'link' | 'provider'

function heading (screen: string) {
  return screen === 'code' ? words.authenticator : words.recovery
}

export default defineComponent({
  name: 'TwoStepScreen',
  components: {
    AccountChip,
    AuthButton,
    AuthField,
    AuthScreens,
    BackButton,
    CodeBoxes,
    Countdown,
    InlineAlert,
    ...(phoneApprovalEnabled ? { AppApprovalStep: () => import('./AppApprovalStep.vue') } : {})
  },
  props: {
    canStartPasskey: Boolean,
    approval: { type: Object as PropType<AppApproval>, default: undefined },
    client: { type: String, default: '' },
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
    change: () => true,
    passkey: () => true,
    scene: (step: ArtStep) => !!step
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
    const phone = ref(phoneApprovalEnabled && !!props.approval)
    const initialScreen = ref('code')
    let screen = 'code'
    let current = true
    let retryDeadline = 0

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

    function fallback (target: 'code' | 'recovery') {
      initialScreen.value = target
      phone.value = false
      setScreen(target)
      emit('scene', 'code')
      nextTick(() => {
        if (desktop.value && target === 'code') boxes.value?.focusBox(0)
        else document.querySelector<HTMLElement>('.auth-screen h1')?.focus()
      })
    }

    function online () {
      if (issue.value?.kind === 'offline') issue.value = null
    }

    onMounted(() => {
      if (!phone.value) document.title = heading(screen) + ' · MUON3D'
      if (!signInDesktop) {
        desktop.value = window.matchMedia?.('(pointer: fine) and (min-width: 1024px)').matches ?? false
        if (desktop.value) boxes.value?.focusBox(0)
      }
      window.addEventListener('online', online)
    })
    onBeforeUnmount(() => {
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
      words,
      phone,
      initialScreen,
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
