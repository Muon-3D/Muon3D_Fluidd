<template>
  <AuthScreens
    initial-screen="offer"
    :track-history="false"
  >
    <Fingerprint />
    <h1
      ref="heading"
      class="auth-h1"
      tabindex="-1"
    >
      {{ round === 1 ? 'Sign in faster next time' : 'Set up a passkey' }}
    </h1>
    <p class="auth-text">
      {{ round === 1
        ? 'Use your fingerprint, face or screen lock instead of a password. The passkey stays on your device and works across MUON3D.'
        : "It's easier and safer than a password. A passkey uses your fingerprint, face or screen lock, and it stays on your device." }}
    </p>
    <InlineAlert v-if="failed">
      No passkey was added. You can add one later in your account.
    </InlineAlert>
    <p
      v-if="added"
      role="status"
    >
      Passkey added.
    </p>
    <AuthButton
      :disabled="busy"
      @click="choose(true)"
    >
      <template #icon>
        <svg viewBox="0 0 24 24"><path :d="keyIcon" /></svg>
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
    <p
      v-if="round === 2"
      class="auth-small"
    >
      We won't ask again here. You can add a passkey at any time from Account › Security check-up.
    </p>
  </AuthScreens>
</template>

<script lang="ts">
import { defineComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { mdiKeyOutline } from '@mdi/js'
import { createPasskey, deviceLabel } from '@/services/account/webauthn'
import { apiFetch } from '../../services/api'
import { getPendingSession } from '../../services/session'
import AuthScreens from '../AuthScreens.vue'
import Fingerprint from '../Fingerprint.vue'
import InlineAlert from '../InlineAlert.vue'
import AuthButton from '../AuthButton.vue'

export default defineComponent({
  name: 'PasskeyOffer',
  components: { AuthScreens, Fingerprint, InlineAlert, AuthButton },
  props: { round: { type: Number, required: true } },
  emits: ['done'],
  setup (props, { emit }) {
    const heading = ref<HTMLElement>()
    const busy = ref(false)
    const failed = ref(false)
    const added = ref(false)
    const controller = new AbortController()
    const signal = controller.signal
    onMounted(() => {
      document.title = heading.value?.textContent?.trim() + ' · MUON3D'
      heading.value?.focus()
    })
    onBeforeUnmount(() => controller.abort())

    async function choose (add: boolean) {
      const session = getPendingSession()
      if (busy.value || !session) return
      busy.value = true
      failed.value = false
      const request = { method: 'POST', bearer: session.token, signal }
      if (!add) {
        await apiFetch('/v1/me/passkey-prompt', {
          ...request, body: { action: 'not_now', round: props.round }
        }).catch(() => undefined)
      } else {
        try {
          const options = await apiFetch<{ ceremony_id: string, options: { publicKey: Record<string, unknown> } }>('/v1/me/passkeys/options', request)
          if (signal.aborted || session !== getPendingSession()) return
          const credential = await createPasskey(options.options.publicKey)
          if (signal.aborted || session !== getPendingSession()) return
          const result = await apiFetch<{ handoff_continuation?: string }>('/v1/me/passkeys', {
            ...request, body: { ceremony_id: options.ceremony_id, credential, name: deviceLabel() }
          })
          // Enrollment revokes the original session. Only /v1/handoff accepts the continuation.
          if (signal.aborted || session !== getPendingSession()) return
          if (result.handoff_continuation) session.token = result.handoff_continuation
          added.value = true
          await new Promise(resolve => setTimeout(resolve, 600))
        } catch {
          failed.value = true
          busy.value = false
          return
        }
      }
      if (!signal.aborted && session === getPendingSession()) emit('done')
    }
    return { keyIcon: mdiKeyOutline, heading, busy, failed, added, choose }
  }
})
</script>
