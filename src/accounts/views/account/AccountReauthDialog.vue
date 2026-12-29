<template>
  <ADialog
    :open="open"
    :eyebrow="words.confirmYou"
    :title="heading"
    @close="$emit('cancel')"
  >
    <p class="reauth__reason">
      {{ reason }}
    </p>
    <div
      v-if="hasPasskey && supported && !enteringCode && !noKeys"
      class="reauth__keys"
    >
      <AButton
        v-if="local !== false"
        :variant="local ? 'primary' : 'secondary'"
        data-tid="reauth-passkey"
        data-dialog-initial
        :loading="busy === 'local'"
        :disabled="passkeyBusy"
        @click="confirmPasskey('local')"
      >
        {{ words.localKey }}
      </AButton>
      <AButton
        data-tid="reauth-phone"
        :loading="busy === 'phone'"
        :disabled="passkeyBusy"
        @click="confirmPasskey('phone')"
      >
        {{ words.phoneKey }}
      </AButton>
    </div>
    <p
      v-if="note"
      class="reauth__note"
      role="status"
    >
      {{ note }}
    </p>
    <!-- No email challenge endpoint yet. Never submit an email code as MFA. -->
    <AButton
      v-if="emailOffered && !enteringCode"
      disabled
    >
      {{ words.emailCode }}
    </AButton>
    <form
      v-if="hasPassword || codeOnly"
      id="acct-reauth-form"
      class="reauth__form"
      @submit.prevent="submit"
    >
      <AuthField
        v-if="!enteringCode"
        id="acct-reauth-password"
        v-model="password"
        :label="words.password"
        type="password"
        :disabled="passkeyBusy"
        autocomplete="current-password"
      />
      <CodeBoxes
        v-else
        :label="words.appCode"
        allow-recovery
        autofocus
        @recovery="recovery = $event"
        @input="code = $event"
      />
      <p
        v-if="!enteringCode && needsCode"
        class="reauth__note"
      >
        {{ words.thenCode }}
      </p>
      <AButton
        v-if="enteringCode && !codeOnly"
        variant="text"
        data-tid="reauth-back"
        @click="back"
      >
        {{ words.back }}
      </AButton>
    </form>
    <p
      v-else-if="!hasPasskey"
      class="reauth__note"
    >
      {{ words.recent }}
    </p>
    <p
      v-if="!enteringCode || codeOnly"
      class="reauth__note"
    >
      <template v-if="staff">
        {{ words.adminHelp }}
      </template>
      <a
        v-else
        :href="help"
        target="_blank"
        rel="noreferrer"
      >{{ words.keyHelp }}</a>
    </p>
    <p
      v-if="error"
      class="reauth__error"
      role="alert"
    >
      {{ error }}
    </p>
    <template #actions>
      <AButton
        data-dialog-cancel
        @click="$emit('cancel')"
      >
        {{ words.cancel }}
      </AButton>
      <AButton
        v-if="recentOnly"
        variant="primary"
        @click="$emit('submit', {})"
      >
        {{ words.justSignedIn }}
      </AButton>
      <AButton
        v-if="hasPassword || codeOnly"
        variant="primary"
        type="submit"
        form="acct-reauth-form"
        :disabled="passkeyBusy || (enteringCode ? !code : !password)"
      >
        {{ words.continue }}
      </AButton>
    </template>
  </ADialog>
</template>

<script lang="ts">
import { words } from '../../services/words'
import { HELP_URL } from '../../services/links'
import { clearGeneration } from '../../services/api'
import { forgetPasskey, passkeyHere, rememberPasskey, supportsImmediateGet } from '../../services/passkey-hint'
import { computed, defineComponent, onBeforeUnmount, ref, watch, type PropType } from 'vue'
import { cancelledPasskey, passkeysSupported, usePasskey } from '@/services/account/webauthn'
import CodeBoxes from '../../components/CodeBoxes.vue'
import AuthField from '../../components/AuthField.vue'
import AButton from '../../ui/AButton.vue'
import ADialog from '../../ui/ADialog.vue'
import { accountsApi, ApiProblem, confirmationMessage, type ReauthBody } from '../../services/account-api'

export default defineComponent({
  name: 'AccountReauthDialog',
  components: { AButton, ADialog, AuthField, CodeBoxes },
  props: {
    open: Boolean,
    accountId: { type: String, default: undefined },
    staff: Boolean,
    emailOffered: Boolean,
    passkeyApi: {
      type: Object as PropType<Pick<typeof accountsApi, 'passkeyReauthOptions' | 'passkeyReauth'>>,
      default: undefined
    },
    needsCode: Boolean,
    codeOnly: Boolean,
    recentOnly: Boolean,
    hasPassword: { type: Boolean, default: true },
    hasPasskey: Boolean,
    reason: { type: String, default: '' }
  },
  emits: ['submit', 'cancel'],
  setup (props, { emit }) {
    const password = ref('')
    const code = ref('')
    const error = ref('')
    const supported = passkeysSupported()
    const local = ref<boolean>()
    const noKeys = ref(false)
    const note = ref('')
    const busy = ref<'local' | 'phone'>()
    const passkeyBusy = computed(() => !!busy.value)
    const enteringCode = ref(false)
    const recovery = ref(false)
    const heading = computed(() => {
      if (enteringCode.value) return recovery.value ? words.recovery : words.authenticator
      return props.hasPasskey && !props.hasPassword ? words.confirmKey : words.verify
    })
    let controller: AbortController | undefined
    let immediate = Promise.resolve(false)

    function reset () {
      controller?.abort()
      controller = undefined
      busy.value = undefined
      password.value = code.value = note.value = error.value = ''
      recovery.value = noKeys.value = false
      enteringCode.value = props.codeOnly
      if (props.open && props.hasPasskey && supported) {
        local.value = passkeyHere(props.accountId)
        immediate = supportsImmediateGet()
      }
    }
    watch(() => [props.open, props.accountId, props.codeOnly, props.hasPasskey], reset, { immediate: true })
    onBeforeUnmount(() => controller?.abort())

    function back () {
      password.value = code.value = ''
      recovery.value = enteringCode.value = false
    }

    function submit () {
      if (passkeyBusy.value || (!props.codeOnly && !password.value)) return
      error.value = note.value = ''
      if (props.needsCode && !enteringCode.value) {
        enteringCode.value = true
        return
      }
      if (enteringCode.value && !code.value) return
      const body: ReauthBody = {}
      if (password.value) body.password = password.value
      if (code.value) body.code = code.value
      emit('submit', body)
    }

    async function confirmPasskey (choice: 'local' | 'phone') {
      if (passkeyBusy.value || !props.open) return
      const request = controller = new AbortController()
      const generation = clearGeneration()
      const active = () => props.open && !request.signal.aborted && generation === clearGeneration()
      const api = props.passkeyApi ?? accountsApi
      busy.value = choice
      note.value = error.value = ''
      try {
        const options = await api.passkeyReauthOptions()
        if (!active()) return
        const key = options.options.publicKey
        // Missing or empty would ask for every discoverable account.
        if (!Array.isArray(key.allowCredentials) || !key.allowCredentials.length) {
          noKeys.value = true
          note.value = words.noKey
          return
        }
        const expired = () => !Number.isFinite(options.expires_at) || options.expires_at * 1000 <= Date.now()
        const quick = choice === 'local' && await immediate
        if (!active()) return
        if (expired()) { error.value = words.expiredKey; return }
        const credential = await usePasskey(choice === 'phone'
          ? { ...key, hints: ['hybrid', 'security-key'] }
          : key, request.signal, quick)
        if (!active()) return
        if (expired()) { error.value = words.expiredKey; return }
        const answer = await api.passkeyReauth(options.ceremony_id, credential)
        if (!active()) return
        if (!answer.ok || expired()) {
          error.value = expired() ? words.expiredKey : words.failedKey
          return
        }
        if (choice === 'local') rememberPasskey(props.accountId)
        emit('submit', {})
      } catch (err) {
        if (!active()) return
        if (cancelledPasskey(err)) {
          note.value = words.cancelledKey
        } else if (err instanceof DOMException && err.name === 'NotFoundError') {
          if (choice === 'local') {
            forgetPasskey(props.accountId)
            local.value = false
          }
          note.value = words.noKey
        } else if (err instanceof ApiProblem && err.status === 409 && err.code !== 'account_changed') {
          forgetPasskey(props.accountId)
          noKeys.value = true
          note.value = words.noKey
        } else {
          error.value = err instanceof ApiProblem ? confirmationMessage(err) : words.failedKey
        }
      } finally {
        if (controller === request) busy.value = undefined
      }
    }

    return { words, help: HELP_URL, supported, busy, note, local, noKeys, back, heading, recovery, password, code, enteringCode, error, passkeyBusy, submit, confirmPasskey }
  }
})
</script>

<style scoped>
.reauth__reason {
  margin: 0;
}

.reauth__keys {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.reauth__keys .a-btn {
  flex: 1 1 150px;
  height: auto;
  min-height: 48px;
  padding: 10px 14px;
  white-space: normal;
  line-height: 1.3;
}

.reauth__form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.reauth__note {
  margin: 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
  line-height: 1.45;
}

.reauth__error {
  margin: 0;
  color: var(--m3d-danger);
  font-size: 13px;
  line-height: 1.45;
}
</style>
