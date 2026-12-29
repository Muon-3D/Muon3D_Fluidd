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
      v-if="changed"
      variant="warning"
    >
      {{ words.accountChanged }}
    </InlineAlert>
    <InlineAlert
      v-else-if="failed"
      variant="warning"
    >
      <span
        v-if="refusal"
        class="passkey-offer__said"
      >{{ refusal }}</span>
      No passkey was added. You can add one later in your account.
      <span v-if="staffHelp">{{ words.adminHelp }}</span>
    </InlineAlert>
    <p
      v-if="added"
      class="auth-text"
      role="status"
    >
      Passkey added.
    </p>
    <template v-if="staffAfter">
      <p class="auth-text">
        {{ words.nextSignIn }}
        <!-- A new tab: the sign-in waiting here goes on. -->
        <a
          v-if="!staffAfter.app"
          href="/account/security"
          target="_blank"
          rel="noopener"
        >{{ words.setUpApp }}</a>
      </p>
      <AuthButton @click="finish">
        {{ words.continue }}
      </AuthButton>
    </template>
    <AuthButton
      v-if="!staffAfter"
      :disabled="busy"
      @click="choose(true)"
    >
      <template #icon>
        <AIcon name="key-round" />
      </template>
      Add a passkey
    </AuthButton>
    <AuthButton
      v-if="!staffAfter"
      variant="secondary"
      :disabled="busy"
      @click="choose(false)"
    >
      Not now
    </AuthButton>
    <AccountReauthDialog
      v-if="prompt"
      open
      v-bind="prompt"
      @cancel="respond(null)"
      @submit="respond"
    />
    <slot />
  </div>
</template>

<script lang="ts">
import { defineComponent, onBeforeUnmount, ref } from 'vue'
import { createPasskey, deviceLabel } from '@/services/account/webauthn'
import type { AccountMe, accountsApi, ReauthBody } from '../../services/account-api'
import { ApiProblem, apiFetch } from '../../services/api'
import { accountChanged, ceremonyOpen, confirmationChoices, enrollmentReason, hasStaffRole, possibleProofs } from '../../services/confirmation'
import { words } from '../../services/words'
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
    const changed = ref(false)
    // Staff read one more line, so the page waits for them.
    const staffAfter = ref<{ app: boolean }>()
    // The server's own words for its latest refusal.
    const refusal = ref('')
    const controller = new AbortController()
    const signal = controller.signal
    const session = getPendingSession()
    const current = () => !signal.aborted && session === getPendingSession()
    type ProofApi = Pick<typeof accountsApi, 'passkeyReauthOptions' | 'passkeyReauth'>
    const prompt = ref<(ReturnType<typeof confirmationChoices> & { reason: string, passkeyApi: ProofApi }) | null>(null)
    const staffHelp = ref(false)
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

    // Asks for the proof a refusal or the ceremony named. Undefined: cannot ask.
    async function askProof (ext: Record<string, unknown>, said = '') {
      if (!session) return
      const request = { method: 'POST', ...signInSessionRequest(session), signal }
      const me = await apiFetch<AccountMe>('/v1/me', { ...request, method: 'GET', cache: 'no-store' })
      if (!current() || !session.account.id || me.account.id !== session.account.id) return
      const methods = me.sign_in
      const staff = hasStaffRole(me)
      staffHelp.value = staff
      const ways = possibleProofs(ext) ? ext : undefined
      if (!ways && (!methods || ext.reauth_required !== true || (!methods.passkeys && (staff ? !methods.two_step : !methods.password)))) return
      // This sign-in has no account-page bearer. Bind both requests
      // to the same pending session as the registration.
      const passkeyApi: ProofApi = {
        passkeyReauthOptions: () => apiFetch('/v1/me/reauth/passkey/options', { ...request, body: {} }),
        passkeyReauth: (ceremony, credential) => apiFetch('/v1/me/reauth/passkey', {
          ...request, body: { ceremony_id: ceremony, credential }
        })
      }
      // Let a failed load return to the offer before waiting for input.
      await import('../../views/account/AccountReauthDialog.vue')
      if (!current()) return
      return new Promise<ReauthBody | null>(resolve => {
        resolveProof = resolve
        const mode = ways ? 'enroll' : staff ? (methods?.passkeys ? 'enroll' : 'code') : 'normal'
        prompt.value = { ...confirmationChoices(me, mode, ways), reason: said || enrollmentReason(me, ways), passkeyApi }
      })
    }

    // A bare status is no reason.
    const reasonOf = (error: ApiProblem) => /^(HTTP \d+)?$/i.test(error.detail) ? '' : error.detail
    const serverWords = (error: ApiProblem) => reasonOf(error) || words.noReason

    function finish () {
      if (current()) emit('done')
    }

    async function choose (add: boolean) {
      if (busy.value || !session || !current()) return
      busy.value = true
      failed.value = false
      changed.value = false
      refusal.value = ''
      staffHelp.value = false
      const accountId = session.account.id
      const request = { method: 'POST', ...signInSessionRequest(session), signal }
      if (!add) {
        await apiFetch('/v1/me/passkey-prompt', {
          ...request, body: { action: 'not_now', round: props.round }
        }).catch(() => undefined)
      } else {
        try {
          const start = () => apiFetch<{ ceremony_id: string, options: { publicKey: Record<string, unknown> }, possible_proofs?: unknown }>('/v1/me/passkeys/options', request)
          let asked = Date.now()
          let options = await start()
          if (!current()) return
          let first: ReauthBody = {}
          if (possibleProofs(options)) {
            const proof = await askProof(options)
            if (!current() || !proof) throw new Error('Not confirmed')
            first = proof
            if (!ceremonyOpen(options.options.publicKey, asked)) {
              asked = Date.now()
              options = await start()
              if (!current()) return
            }
          }
          // Asked before the write, which can replace this sign-in's token.
          const staff = apiFetch<AccountMe>('/v1/me', { ...request, method: 'GET', cache: 'no-store' })
            .then(me => hasStaffRole(me) ? { app: me.sign_in?.two_step !== false } : undefined, () => undefined)
          const credential = await createPasskey(options.options.publicKey)
          if (!current()) return
          const registration = { ceremony_id: options.ceremony_id, credential, name: deviceLabel() }
          const save = (proof: ReauthBody) => apiFetch<{ handoff_continuation?: string }>('/v1/me/passkeys', {
            ...request, body: { ...registration, account_id: accountId, ...proof }
          })
          const result = await save(first).catch(async error => {
            if (!current() || !(error instanceof ApiProblem) || error.status !== 403) throw error
            refusal.value = serverWords(error)
            // Without the server's words the dialog keeps its own reason: it is asking, not giving up.
            const proof = await askProof(error.ext, reasonOf(error))
            if (!current() || !proof) throw error
            return save(proof)
          })
          if (!current()) return
          // Some sessions return a single-use continuation for the handoff.
          if (result?.handoff_continuation) session.token = result.handoff_continuation
          rememberPasskey(session.account.id)
          added.value = true
          refusal.value = ''
          // Everything is saved: a look that hangs must not hold the sign-in up.
          const after = await Promise.race([staff, new Promise<undefined>(resolve => setTimeout(resolve, 3000))])
          if (after) {
            if (current()) staffAfter.value = after
            return
          }
        } catch (error) {
          changed.value = accountChanged(error)
          if (error instanceof ApiProblem && error.status === 403) refusal.value = serverWords(error)
          failed.value = true
          busy.value = false
          return
        }
      }
      finish()
    }
    return { busy, failed, added, changed, staffAfter, refusal, finish, choose, prompt, respond, words, staffHelp }
  }
})
</script>

<style scoped>
.passkey-offer {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.passkey-offer__said {
  display: block;
}
</style>
