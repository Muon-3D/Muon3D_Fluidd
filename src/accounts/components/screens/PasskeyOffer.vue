<template>
  <div class="passkey-offer">
    <Fingerprint />
    <h1
      tabindex="-1"
      class="auth-h1"
    >
      {{ round === 1 ? 'Sign in faster next time' : 'Set up a passkey' }}
    </h1>
    <p class="auth-text">
      Use your fingerprint, face or screen lock instead of a password.
      The passkey stays on your device and works across MUON3D.
    </p>
    <InlineAlert
      v-if="failed"
      variant="warning"
    >
      No passkey was added. You can add one later in your account.
    </InlineAlert>
    <p
      v-if="added"
      class="auth-text"
      role="status"
    >
      Passkey added.
    </p>
    <AuthButton
      :disabled="busy"
      @click="choose(true)"
    >
      <template #icon>
        <AIcon name="key-round" />
      </template>
      Add a passkey
    </AuthButton>
    <AuthButton
      variant="secondary"
      :disabled="busy"
      @click="choose(false)"
    >
      Not now
    </AuthButton>
    <AccountReauthDialog
      v-if="prompt"
      open
      :needs-code="prompt.needsCode"
      :code-only="prompt.codeOnly"
      :has-password="!prompt.codeOnly"
      reason="Confirm it’s you to add a passkey."
      @cancel="respond(null)"
      @submit="respond"
    />
    <slot />
  </div>
</template>

<script lang="ts">
import { defineComponent, onBeforeUnmount, ref } from 'vue'
import { createPasskey, deviceLabel } from '@/services/account/webauthn'
import type { AccountMe, ReauthBody } from '../../services/account-api'
import { ApiProblem, apiFetch } from '../../services/api'
import { rememberPasskey } from '../../services/passkey-hint'
import { getPendingSession, signInSessionRequest } from '../../services/session'
import AIcon from '../../ui/AIcon.vue'
import AuthButton from '../AuthButton.vue'
import Fingerprint from '../Fingerprint.vue'
import InlineAlert from '../InlineAlert.vue'

export default defineComponent({
  name: 'PasskeyOffer',
  components: {
    AIcon,
    AuthButton,
    Fingerprint,
    InlineAlert,
    AccountReauthDialog: () => import('../../views/account/AccountReauthDialog.vue')
  },
  props: { round: { type: Number, required: true } },
  emits: ['done'],
  setup (props, { emit }) {
    const busy = ref(false)
    const failed = ref(false)
    const added = ref(false)
    const controller = new AbortController()
    const signal = controller.signal
    const session = getPendingSession()
    const current = () => !signal.aborted && session === getPendingSession()
    const prompt = ref<{ needsCode: boolean, codeOnly: boolean } | null>(null)
    let resolveProof: ((body: ReauthBody | null) => void) | undefined

    function respond (proof: ReauthBody | null) {
      prompt.value = null
      resolveProof?.(proof)
      resolveProof = undefined
    }

    onBeforeUnmount(() => {
      controller.abort()
      respond(null)
    })

    async function choose (add: boolean) {
      if (busy.value || !session || !current()) return
      busy.value = true
      failed.value = false
      const request = { method: 'POST', ...signInSessionRequest(session), signal }
      if (!add) {
        await apiFetch('/v1/me/passkey-prompt', {
          ...request, body: { action: 'not_now', round: props.round }
        }).catch(() => undefined)
      } else {
        try {
          const options = await apiFetch<{ ceremony_id: string, options: { publicKey: Record<string, unknown> } }>('/v1/me/passkeys/options', request)
          if (!current()) return
          const credential = await createPasskey(options.options.publicKey)
          if (!current()) return
          const registration = { ceremony_id: options.ceremony_id, credential, name: deviceLabel() }
          const save = (proof: ReauthBody) => apiFetch<{ handoff_continuation?: string }>('/v1/me/passkeys', {
            ...request, body: { ...registration, ...proof }
          })
          const result = await save({}).catch(async error => {
            if (!current() || !(error instanceof ApiProblem) || error.status !== 403 || error.ext.reauth_required !== true) throw error
            const me = await apiFetch<AccountMe>('/v1/me', { ...request, method: 'GET', cache: 'no-store' })
            if (!current() || !session.account.id || me.account.id !== session.account.id) throw error
            const methods = me.sign_in
            const staff = Boolean(me.staff_roles?.length || me.staff_role || me.account.staff_role)
            if (!methods || methods.passkeys || (staff ? !methods.two_step : !methods.password)) throw error
            // Let a failed load return to the offer before waiting for input.
            await import('../../views/account/AccountReauthDialog.vue')
            if (!current()) throw error
            const proof = await new Promise<ReauthBody | null>(resolve => {
              resolveProof = resolve
              prompt.value = { codeOnly: staff, needsCode: methods.two_step }
            })
            if (!current() || !proof) throw error
            return save(proof)
          })
          if (!current()) return
          // Some sessions return a single-use continuation for the handoff.
          if (result?.handoff_continuation) session.token = result.handoff_continuation
          rememberPasskey(session.account.id)
          added.value = true
        } catch {
          failed.value = true
          busy.value = false
          return
        }
      }
      if (current()) emit('done')
    }
    return { busy, failed, added, choose, prompt, respond }
  }
})
</script>

<style scoped>
.passkey-offer {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
</style>
