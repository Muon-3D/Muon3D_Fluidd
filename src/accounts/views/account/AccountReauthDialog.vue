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
    <template v-if="passkeyOnly">
      <p class="reauth__reason">
        {{ words.usePasskey }}
      </p>
      <p class="reauth__note">
        {{ words.lostPasskey }}
      </p>
    </template>
    <ul
      v-if="rows.length && !enteringCode"
      class="reauth__ways"
    >
      <li
        v-for="(row, index) in rows"
        :key="row.id"
        class="reauth__way"
      >
        <button
          type="button"
          class="reauth__row"
          :data-tid="row.tid"
          :data-dialog-initial="index === 0 && !passwordOpen ? '' : undefined"
          :aria-disabled="row.from || passkeyBusy ? 'true' : undefined"
          :aria-busy="busy === row.id ? 'true' : undefined"
          :aria-expanded="row.id === 'password' && !row.from ? (passwordOpen ? 'true' : 'false') : undefined"
          @click="choose(row)"
        >
          <AIcon
            :name="row.icon"
            :size="20"
          />
          <span class="reauth__text">
            <span class="reauth__title">{{ row.title }}</span>
            <span class="reauth__line">{{ row.line }}</span>
          </span>
          <span
            v-if="busy === row.id"
            class="reauth__spin"
            aria-hidden="true"
          />
        </button>
        <form
          v-if="row.id === 'password' && !row.from && passwordOpen"
          id="acct-reauth-form"
          class="reauth__form"
          @submit.prevent="submit"
        >
          <AuthField
            id="acct-reauth-password"
            v-model="password"
            :label="words.password"
            type="password"
            :disabled="passkeyBusy"
            autocomplete="current-password"
          />
          <p
            v-if="needsCode"
            class="reauth__note"
          >
            {{ allowRecovery ? words.thenCode : words.thenAppCode }}
          </p>
        </form>
      </li>
    </ul>
    <p
      v-if="note"
      class="reauth__note"
      role="status"
    >
      {{ note }}
    </p>
    <form
      v-if="enteringCode"
      id="acct-reauth-form"
      class="reauth__form"
      @submit.prevent="submit"
    >
      <CodeBoxes
        :label="words.appCode"
        :allow-recovery="allowRecovery"
        autofocus
        @recovery="recovery = $event"
        @input="code = $event"
      />
      <AButton
        v-if="!codeOnly"
        variant="text"
        data-tid="reauth-back"
        @click="back"
      >
        {{ words.back }}
      </AButton>
    </form>
    <p
      v-if="nothing"
      class="reauth__note"
      data-tid="reauth-no-way"
    >
      {{ staff ? words.noWayStaff : words.noWayUser }}
    </p>
    <p
      v-if="!enteringCode || codeOnly"
      class="reauth__note"
    >
      <template v-if="staff && !nothing && !passkeyOnly">
        {{ words.adminHelp }}
      </template>
      <a
        v-if="!staff"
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
        v-if="passwordOpen || enteringCode"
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
import { forgetPasskey, passkeyHere, rememberPasskey } from '../../services/passkey-hint'
import { computed, defineComponent, nextTick, onBeforeUnmount, ref, watch, type PropType } from 'vue'
import type { LaterProof, Proof } from '../../services/confirmation'
import { cancelledPasskey, passkeysSupported, usePasskey } from '@/services/account/webauthn'
import CodeBoxes from '../../components/CodeBoxes.vue'
import AuthField from '../../components/AuthField.vue'
import AButton from '../../ui/AButton.vue'
import AIcon from '../../ui/AIcon.vue'
import ADialog from '../../ui/ADialog.vue'
import { accountsApi, ApiProblem, confirmationMessage, type ReauthBody } from '../../services/account-api'

type Choice = 'local' | 'phone' | 'security'
interface Row { id: string, tid: string, icon: string, title: string, line: string, from?: Date }

const hints: Record<Choice, string[]> = { local: ['client-device'], phone: ['hybrid'], security: ['security-key'] }

export default defineComponent({
  name: 'AccountReauthDialog',
  components: { AButton, ADialog, AIcon, AuthField, CodeBoxes },
  props: {
    open: Boolean,
    accountId: { type: String, default: undefined },
    staff: Boolean,
    // The server named the ways itself.
    listed: Boolean,
    later: { type: Array as PropType<LaterProof[]>, default: () => [] },
    allowRecovery: { type: Boolean, default: true },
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
    const busy = ref<Choice>()
    const opened = ref(false)
    const passkeyBusy = computed(() => !!busy.value)
    const enteringCode = ref(false)
    const recovery = ref(false)
    const heading = computed(() => {
      if (enteringCode.value) return recovery.value ? words.recovery : words.authenticator
      return props.hasPasskey && !props.hasPassword ? words.confirmKey : words.verify
    })
    const keys = computed(() => props.hasPasskey && supported && !noKeys.value)

    const rows = computed(() => {
      if (props.codeOnly) return []
      const passwordRow: Row = {
        id: 'password',
        tid: 'reauth-password',
        icon: 'lock',
        title: props.needsCode ? words.passwordApp : words.password,
        line: props.needsCode ? words.passwordAppLine : words.passwordLine
      }
      const here: Row = { id: 'local', tid: 'reauth-passkey', icon: 'laptop', title: words.localKey, line: words.localKeyLine }
      const phone: Row = { id: 'phone', tid: 'reauth-phone', icon: 'smartphone', title: words.phoneKey, line: words.phoneKeyLine }
      const security: Row = { id: 'security', tid: 'reauth-security', icon: 'usb', title: words.securityKey, line: words.securityKeyLine }
      const recent: Row = { id: 'recent', tid: 'reauth-recent', icon: 'check', title: words.justSignedIn, line: words.recent }
      const list: Row[] = []
      if (keys.value) {
        // This device goes first only where a passkey is known to be here.
        if (local.value === false) list.push(phone, security)
        else list.push(...(local.value ? [here, phone] : [phone, here]), security)
      }
      if (props.hasPassword) list.push(passwordRow)
      if (props.recentOnly) list.push(recent)
      const format = new Intl.DateTimeFormat(document.documentElement.lang.replace('_', '-') || 'en', { day: 'numeric', month: 'long' })
      const byProof: Record<Proof, Row> = {
        passkey: here,
        password_recovery_code: { ...passwordRow, title: words.passwordApp },
        password_app_code: { ...passwordRow, title: words.passwordApp },
        password: { ...passwordRow, title: words.password },
        recent_sign_in: recent
      }
      for (const { proof, from } of props.later) {
        list.push({ ...byProof[proof], id: 'later-' + proof, tid: 'reauth-later', from, line: words.worksFrom.replace('{date}', () => format.format(from)) })
      }
      return list
    })
    // A password that is the only way needs no press first.
    const passwordOpen = computed(() => !enteringCode.value && props.hasPassword && !props.codeOnly &&
      (opened.value || rows.value.filter(row => !row.from).length === 1))
    const nothing = computed(() => props.listed && !enteringCode.value && !rows.value.some(row => !row.from))
    // The server takes a passkey and nothing else: say which, and who helps without one.
    const passkeyOnly = computed(() => props.listed && props.staff && props.hasPasskey &&
      !props.hasPassword && !props.needsCode && !props.recentOnly)
    let controller: AbortController | undefined

    function reset () {
      controller?.abort()
      controller = undefined
      busy.value = undefined
      password.value = code.value = note.value = error.value = ''
      recovery.value = noKeys.value = opened.value = false
      enteringCode.value = props.codeOnly
      local.value = props.open && props.hasPasskey ? passkeyHere(props.accountId) : undefined
    }
    watch(() => [props.open, props.accountId, props.codeOnly, props.hasPasskey], reset, { immediate: true })
    onBeforeUnmount(() => controller?.abort())

    function back () {
      password.value = code.value = ''
      recovery.value = enteringCode.value = false
    }

    async function choose (row: Row) {
      if (row.from || passkeyBusy.value) return
      if (row.id === 'password') {
        opened.value = true
        await nextTick()
        document.getElementById('acct-reauth-password')?.focus()
      } else if (row.id === 'recent') {
        emit('submit', {})
      } else {
        await confirmPasskey(row.id as Choice)
      }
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

    async function confirmPasskey (choice: Choice) {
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
        if (expired()) { error.value = words.expiredKey; return }
        // An ordinary request for this account's keys only. The hint says
        // where the browser should look first.
        const credential = await usePasskey({ ...key, hints: hints[choice] }, request.signal)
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
          note.value = choice === 'local' ? words.noKeyHere : words.noKey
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

    return { words, help: HELP_URL, passkeyOnly, busy, note, rows, passwordOpen, nothing, choose, back, heading, recovery, password, code, enteringCode, error, passkeyBusy, submit }
  }
})
</script>

<style scoped>
.reauth__reason {
  margin: 0;
}

.reauth__ways {
  margin: 0;
  padding: 0;
  list-style: none;
}

.reauth__way {
  border-top: 1px solid var(--m3d-border);
}

.reauth__way:first-child {
  border-top: 0;
}

.reauth__row {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 60px;
  padding: 10px 8px;
  border: 0;
  border-radius: var(--m3d-radius-lg);
  background: transparent;
  color: var(--m3d-text);
  font-family: var(--m3d-font-sans);
  text-align: start;
  cursor: pointer;
}

.reauth__row:hover:not([aria-disabled]) {
  background: var(--m3d-hover);
}

.reauth__row:focus-visible {
  outline: 2px solid var(--m3d-focus-ring);
  outline-offset: -2px;
}

.reauth__row[aria-disabled] {
  color: var(--m3d-text-subtle);
  cursor: not-allowed;
}

.reauth__text {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.reauth__title {
  font: 600 14px / 1.35 var(--m3d-font-sans);
}

.reauth__line {
  color: var(--m3d-text-muted);
  font-size: 13px;
  line-height: 1.4;
}

.reauth__row[aria-disabled] .reauth__line {
  color: inherit;
}

.reauth__spin {
  flex: none;
  width: 15px;
  height: 15px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: reauth-spin 700ms linear infinite;
}

@keyframes reauth-spin {
  to { transform: rotate(1turn); }
}

@media (prefers-reduced-motion: reduce) {
  .reauth__spin {
    animation: none;
  }
}

.reauth__way .reauth__form {
  padding: 4px 8px 12px;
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

.reauth__note a {
  color: var(--m3d-accent-text);
}

.reauth__error {
  margin: 0;
  color: var(--m3d-danger);
  font-size: 13px;
  line-height: 1.45;
}
</style>
