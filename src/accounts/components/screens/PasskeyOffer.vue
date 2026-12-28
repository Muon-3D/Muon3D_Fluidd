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
    <slot />
  </div>
</template>

<script lang="ts">
import { defineComponent, onBeforeUnmount, ref } from 'vue'
import { createPasskey, deviceLabel } from '@/services/account/webauthn'
import { apiFetch } from '../../services/api'
import { getPendingSession, pendingAccountRequest } from '../../services/session'
import AIcon from '../../ui/AIcon.vue'
import AuthButton from '../AuthButton.vue'
import Fingerprint from '../Fingerprint.vue'
import InlineAlert from '../InlineAlert.vue'

export default defineComponent({
  name: 'PasskeyOffer',
  components: { AIcon, AuthButton, Fingerprint, InlineAlert },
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
    onBeforeUnmount(() => controller.abort())

    async function choose (add: boolean) {
      if (busy.value || !session || !current()) return
      busy.value = true
      failed.value = false
      const request = { method: 'POST', ...pendingAccountRequest(session), signal }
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
          const result = await apiFetch<{ handoff_continuation?: string }>('/v1/me/passkeys', {
            ...request, body: { ceremony_id: options.ceremony_id, credential, name: deviceLabel() }
          })
          if (!current()) return
          // Some sessions return a single-use continuation for the handoff.
          if (result?.handoff_continuation) session.token = result.handoff_continuation
          added.value = true
        } catch {
          failed.value = true
          busy.value = false
          return
        }
      }
      if (current()) emit('done')
    }
    return { busy, failed, added, choose }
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
