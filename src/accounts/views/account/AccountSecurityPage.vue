<template>
  <div class="sec-wrap">
    <h1 class="a-sr">
      Sign-in &amp; security
    </h1>

    <AErrorCard
      v-if="loadError"
      class="sec-span-12"
      @retry="load"
    />

    <template v-else-if="page.me.value">
      <!-- Left column: Passkeys (span 6) -->
      <div
        class="sec-col"
        data-tid="security-passkeys"
      >
        <h2 class="sec-h2">
          Passkeys
        </h2>
        <p
          v-if="!passkeys.length"
          class="sec-muted"
        >
          None yet. A passkey signs you in with your fingerprint, face or screen lock.
        </p>

        <div
          v-for="pk in passkeys"
          :key="pk.id"
          class="pk-card"
          data-tid="passkey-card"
        >
          <span
            class="pk-disc"
            aria-hidden="true"
          >
            <AIcon
              :name="inferDeviceIcon(pk.name)"
              :size="20"
            />
          </span>
          <div class="pk-text">
            <b :title="pk.name">{{ pk.name }}</b>
            <span>Added {{ dayText(pk.created_at) }} · last used {{ pk.last_used_at ? shortAgo(pk.last_used_at).toLowerCase() : 'not yet' }}</span>
          </div>
          <AMenu
            :label="`More for ${pk.name}`"
            :width="200"
          >
            <template #trigger>
              <button
                type="button"
                class="pk-dots"
                :aria-label="`More for ${pk.name}`"
                data-tid="passkey-menu"
              >
                <AIcon
                  name="more-horizontal"
                  :size="18"
                />
              </button>
            </template>
            <template #default="{ close }">
              <button
                type="button"
                class="pk-opt"
                role="menuitem"
                @click="openRename(pk); close()"
              >
                Rename
              </button>
              <button
                type="button"
                class="pk-opt pk-opt--danger"
                :class="{ 'pk-opt--dis': ways <= 1 }"
                role="menuitem"
                :aria-disabled="ways <= 1 ? 'true' : undefined"
                :title="ways <= 1 ? 'It’s your only way in' : undefined"
                @click="ways > 1 && (removeTarget = pk, close())"
              >
                <span>Remove</span>
                <small v-if="ways <= 1">It's your only way in</small>
              </button>
            </template>
          </AMenu>
        </div>

        <button
          type="button"
          class="pk-add"
          :class="{ 'pk-add--dis': !canPasskeys || addingPasskey || page.writesDisabled.value }"
          :aria-disabled="(!canPasskeys || addingPasskey || page.writesDisabled.value) ? 'true' : undefined"
          data-tid="passkey-add"
          @click="addPasskey"
        >
          <span
            class="pk-add__disc"
            aria-hidden="true"
          >
            <AIcon
              name="plus"
              :size="18"
            />
          </span>
          <span>{{ canPasskeys ? 'Add a passkey' : "This browser can't make passkeys" }}</span>
        </button>
      </div>

      <!-- Right column: Methods + Signed in with (span 6) -->
      <div class="sec-col">
        <ACard
          class="sec-methods"
          data-tid="security-methods"
        >
          <ARow
            title="Password"
            :help="passwordLine"
          >
            <AButton
              size="sm"
              write
              data-tid="password-change-btn"
              @click="openPasswordDialog"
            >
              {{ hasPassword ? 'Change' : 'Set a password' }}
            </AButton>
          </ARow>

          <ARow
            title="Two-step verification"
            :help="twoStepLine"
          >
            <AButton
              size="sm"
              write
              data-tid="twostep-btn"
              @click="openTwoStep"
            >
              {{ twoStepOn ? 'View' : 'Turn on' }}
            </AButton>
          </ARow>

          <ARow
            title="Emailed sign-in links"
            :help="emailLinksLine"
          >
            <ASwitch
              :value="emailLinksOn"
              label="Emailed sign-in links"
              write
              :disabled="!linksSupported"
              :pending="changingLinks"
              data-tid="email-links-switch"
              @input="changeLinks"
            />
          </ARow>
        </ACard>

        <ACard
          v-if="approvers.length"
          title="Sign-in approvers"
        >
          <ARow
            v-for="device in approvers"
            :key="device.id"
            :title="device.name"
            help="Muon3D app"
          >
            <AButton
              size="sm"
              write
              :disabled="removingApprover"
              :aria-label="'Remove ' + device.name"
              @click="removeApprover(device)"
            >
              Remove
            </AButton>
          </ARow>
        </ACard>

        <ACard
          title="Signed in with"
          data-tid="security-providers"
        >
          <template #end>
            <span class="sec-muted">{{ linkedCount }} linked</span>
          </template>

          <div class="prov-grid">
            <button
              v-for="p in providerRows"
              :key="p.id"
              type="button"
              class="prov-box"
              :class="{ 'prov-box--soon': !p.enabled && !p.linked }"
              :aria-disabled="(!p.enabled && !p.linked) ? 'true' : undefined"
              @click="onProviderBoxClick(p)"
            >
              <ProviderMark :provider="p.id" />
              <span class="prov-box__name">{{ p.name }}</span>
              <span
                class="prov-box__cap"
                :class="{ 'prov-box__cap--accent': p.linked || p.enabled }"
              >
                <AIcon
                  v-if="p.linked"
                  name="check"
                  :size="12"
                />
                {{ p.linked ? 'linked' : p.enabled ? 'Link' : 'Soon' }}
              </span>
            </button>
          </div>

          <div class="prov-list">
            <div
              v-for="p in providerRows"
              :key="p.id"
              class="prov-row"
              :data-tid="`provider-row-${p.id}`"
            >
              <span
                class="prov-mark"
                aria-hidden="true"
              >
                <ProviderMark :provider="p.id" />
              </span>
              <div class="prov-info">
                <div class="prov-title">
                  <b>{{ p.name }}</b>
                  <span
                    v-if="p.isNew"
                    class="prov-new"
                  >New</span>
                </div>
                <span class="prov-sub">{{ p.subLine }}</span>
              </div>
              <AButton
                v-if="p.linked"
                size="sm"
                write
                :disabled="ways <= 1"
                :title="ways <= 1 ? 'It’s your only way in' : undefined"
                @click="unlinkTarget = p"
              >
                Unlink
              </AButton>
              <AButton
                v-else-if="p.enabled"
                size="sm"
                write
                @click="linkProvider(p.id)"
              >
                Link
              </AButton>
              <span
                v-else
                class="sec-muted"
              >Soon</span>
            </div>
          </div>

          <p class="sec-muted">
            Unlinking never locks you out: we keep it greyed while it is your only way in.
          </p>
        </ACard>
      </div>
    </template>

    <!-- Rename passkey dialog -->
    <ADialog
      :open="Boolean(renameTarget)"
      title="Rename passkey"
      @close="renameTarget = null"
    >
      <AuthField
        id="acct-pk-rename"
        v-model="renameDraft"
        label="Name"
        :error="renameError"
      />
      <template #actions>
        <AButton
          data-dialog-cancel
          @click="renameTarget = null"
        >
          Cancel
        </AButton>
        <AButton
          variant="primary"
          write
          :loading="savingRename"
          @click="saveRename"
        >
          Save
        </AButton>
      </template>
    </ADialog>

    <!-- Remove passkey dialog -->
    <ADialog
      :open="Boolean(removeTarget)"
      danger
      eyebrow="Remove passkey"
      :title="`Remove “${removeTarget?.name || ''}”?`"
      @close="removeTarget = null"
    >
      <p class="dlg-copy">
        You won't be able to sign in with it any more. You stay signed in here.
      </p>
      <template #actions>
        <AButton
          data-dialog-cancel
          @click="removeTarget = null"
        >
          Cancel
        </AButton>
        <AButton
          variant="danger"
          write
          :loading="removingPasskey"
          @click="confirmRemovePasskey"
        >
          Remove
        </AButton>
      </template>
    </ADialog>

    <!-- Change password dialog -->
    <ADialog
      :open="passwordOpen"
      :title="hasPassword ? 'Change password' : 'Set a password'"
      @close="passwordOpen = false"
    >
      <AuthField
        id="acct-new-password"
        v-model="newPassword"
        label="New password"
        type="password"
        autocomplete="new-password"
        hint="At least 10 characters."
        :error="passwordError"
      />
      <template #actions>
        <AButton
          data-dialog-cancel
          @click="passwordOpen = false"
        >
          Cancel
        </AButton>
        <AButton
          variant="primary"
          write
          :loading="savingPassword"
          @click="savePassword"
        >
          Save password
        </AButton>
      </template>
    </ADialog>

    <!-- Two-step dialog -->
    <ADialog
      :open="twoStepOpen"
      :title="twoStepOn ? 'Two-step verification' : 'Turn on two-step verification'"
      :persistent="totpBusy || recoveryCodes.length > 0"
      @close="closeTwoStep"
    >
      <template v-if="recoveryCodes.length">
        <p class="dlg-copy">
          Save these recovery codes somewhere safe. Each one works once if you lose your authenticator app.
        </p>
        <div class="rec-codes">
          <code
            v-for="c in recoveryCodes"
            :key="c"
          >{{ c }}</code>
        </div>
      </template>
      <template v-else-if="twoStepOn">
        <p class="dlg-copy">
          Two-step verification is on with an authenticator app.
        </p>
        <AuthField
          id="acct-totp-off-code"
          v-model="totpCode"
          label="Authenticator code (to turn off)"
          inputmode="numeric"
          :error="totpError"
        />
      </template>
      <template v-else>
        <p class="dlg-copy">
          Scan the QR code or add this setup key to your authenticator app, then enter the 6-digit code it shows.
        </p>
        <QrcodeVue
          v-if="totpUrl"
          :value="totpUrl"
          :size="176"
          :margin="4"
          aria-hidden="true"
        />
        <code
          v-if="totpSecret"
          class="totp-secret"
        >{{ totpSecret }}</code>
        <AuthField
          id="acct-totp-confirm-code"
          v-model="totpCode"
          label="6-digit code"
          inputmode="numeric"
          :error="totpError"
        />
      </template>
      <template #actions>
        <template v-if="recoveryCodes.length">
          <AButton
            variant="primary"
            @click="closeTwoStep"
          >
            I've saved them
          </AButton>
        </template>
        <template v-else-if="twoStepOn">
          <AButton
            size="sm"
            write
            :loading="totpBusy"
            @click="renewCodes"
          >
            New recovery codes
          </AButton>
          <AButton
            variant="danger"
            size="sm"
            write
            :loading="totpBusy"
            :disabled="!totpCode.trim()"
            @click="turnOffTwoStep"
          >
            Turn off
          </AButton>
          <AButton
            data-dialog-cancel
            @click="closeTwoStep"
          >
            Close
          </AButton>
        </template>
        <template v-else>
          <AButton
            data-dialog-cancel
            @click="closeTwoStep"
          >
            Cancel
          </AButton>
          <AButton
            variant="primary"
            write
            :loading="totpBusy"
            :disabled="!totpCode.trim()"
            @click="confirmTwoStep"
          >
            Turn on
          </AButton>
        </template>
      </template>
    </ADialog>

    <!-- Unlink provider dialog -->
    <ADialog
      :open="Boolean(unlinkTarget)"
      danger
      eyebrow="Unlink provider"
      :title="`Unlink ${unlinkTarget?.name || ''}?`"
      @close="unlinkTarget = null"
    >
      <p class="dlg-copy">
        You won't be able to sign in with {{ unlinkTarget?.name }} any more.
      </p>
      <template #actions>
        <AButton
          data-dialog-cancel
          @click="unlinkTarget = null"
        >
          Cancel
        </AButton>
        <AButton
          variant="danger"
          write
          :loading="unlinking"
          @click="confirmUnlink"
        >
          Unlink
        </AButton>
      </template>
    </ADialog>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onMounted, ref, watch } from 'vue'
import { enrollPasskey } from './passkey-ceremony'
import { cancelledPasskey, passkeysSupported } from '@/services/account/webauthn'
import AuthField from '../../components/AuthField.vue'
import ProviderMark from '../../components/ProviderMark.vue'
import { getProviders, providerIds, providerNames, startProvider, type Provider, type ProviderId } from '../../services/providers'
import {
  accountsApi,
  ApiProblem,
  isMissingEndpoint,
  isUnauthorized,
  redirectToSignIn,
  type AccountIdentity,
  type AccountPasskey
} from '../../services/account-api'
import { dayText, inferDeviceIcon, shortAgo } from '../../services/account-models'
import AButton from '../../ui/AButton.vue'
import ACard from '../../ui/ACard.vue'
import ADialog from '../../ui/ADialog.vue'
import AErrorCard from '../../ui/AErrorCard.vue'
import AIcon from '../../ui/AIcon.vue'
import AMenu from '../../ui/AMenu.vue'
import ARow from '../../ui/ARow.vue'
import ASwitch from '../../ui/ASwitch.vue'
import { showToast } from '../../ui/toast'
import { useAccountPage } from './page-state'

const HINTS: Record<ProviderId, string> = {
  google: 'Any Google account',
  github: 'Your GitHub account',
  microsoft: 'Personal, work or school account',
  apple: 'Hide-my-email addresses work too'
}

interface ProviderRowView {
  id: ProviderId
  name: string
  enabled: boolean
  linked: boolean
  isNew: boolean
  subLine: string
}

export default defineComponent({
  name: 'AccountSecurityPage',
  components: { QrcodeVue: () => import('qrcode.vue'), AButton, ACard, ADialog, AErrorCard, AIcon, AMenu, ARow, ASwitch, AuthField, ProviderMark },
  setup () {
    const page = useAccountPage()
    const passkeys = ref<AccountPasskey[]>([])
    const identities = ref<AccountIdentity[]>([])
    const providers = ref<Provider[]>([])
    const loadError = ref(false)
    const canPasskeys = passkeysSupported()
    const addingPasskey = ref(false)

    const renameTarget = ref<AccountPasskey | null>(null)
    const renameDraft = ref('')
    const renameError = ref('')
    const savingRename = ref(false)

    const removeTarget = ref<AccountPasskey | null>(null)
    const removingPasskey = ref(false)

    const passwordOpen = ref(false)
    const newPassword = ref('')
    const passwordError = ref('')
    const savingPassword = ref(false)

    const twoStepOpen = ref(false)
    const totpUrl = ref('')
    const totpSecret = ref('')
    const totpCode = ref('')
    const totpError = ref('')
    const totpBusy = ref(false)
    const recoveryCodes = ref<string[]>([])
    let signInAfterCodes = false

    function closeTwoStep () {
      if (totpBusy.value) return
      twoStepOpen.value = false
      totpSecret.value = ''
      totpUrl.value = ''
      totpCode.value = ''
      recoveryCodes.value = []
      if (signInAfterCodes) redirectToSignIn()
      signInAfterCodes = false
    }

    const unlinkTarget = ref<ProviderRowView | null>(null)
    const unlinking = ref(false)

    const hasPassword = computed(() => Boolean(page.me.value?.sign_in?.password ?? page.me.value?.account.has_password))
    const twoStepOn = computed(() => Boolean(page.me.value?.sign_in?.two_step ?? page.me.value?.account.two_step))
    const emailLinksOn = computed(() => page.me.value?.sign_in?.email_links !== false)
    const ways = computed(() => (hasPassword.value ? 1 : 0) + passkeys.value.length + identities.value.length)

    const passwordLine = computed(() => {
      if (!hasPassword.value) return 'Not set'
      const ts = page.me.value?.account.password_changed_at
      return ts ? `Last changed ${dayText(ts)}` : 'Set'
    })

    const changingLinks = ref(false)
    const linksSupported = computed(() => typeof page.me.value?.sign_in?.email_links === 'boolean')
    const emailLinksLine = computed(() => emailLinksOn.value
      ? 'On · links work once, for 15 minutes'
      : 'Off · sign in with a passkey or password')

    async function changeLinks (enabled: boolean) {
      if (!linksSupported.value || changingLinks.value) return
      if (!enabled && !ways.value) {
        showToast({ kind: 'warning', text: 'Add a passkey or a password first.' })
        return
      }
      changingLinks.value = true
      const action = enabled ? 'on' : 'off'
      try {
        const result = await page.withReauth(body => accountsApi.setEmailLinks(enabled, body), `Confirm it’s you to turn ${action} emailed sign-in links.`)
        if (!result) return
        if (!result.ok || result.email_links !== enabled) throw new Error()
        await page.refreshMe()
        showToast({ kind: 'success', text: `Emailed sign-in links turned ${action}.` })
      } catch (err) {
        showToast({
          kind: 'error',
          text: err instanceof ApiProblem && err.status === 409
            ? 'Add a passkey or a password first.'
            : "Couldn't change emailed sign-in links."
        })
      } finally {
        changingLinks.value = false
      }
    }

    const approvers = computed(() => page.me.value?.sign_in?.approvers ?? [])
    const removingApprover = ref(false)
    async function removeApprover (device: { id: string, name: string }) {
      if (removingApprover.value || !window.confirm(`Remove ${device.name} as a sign-in approver?`)) return
      removingApprover.value = true
      try {
        const result = await page.withReauth(body => accountsApi.removeApprover(device.id, body), `Confirm it’s you to remove ${device.name}.`)
        if (!result) return
        if (!result.ok) throw new Error()
        await page.refreshMe()
        showToast({ kind: 'success', text: 'Sign-in approver removed.' })
      } catch {
        showToast({ kind: 'error', text: "Couldn't remove sign-in approver." })
      } finally {
        removingApprover.value = false
      }
    }

    const twoStepLine = computed(() => {
      if (!twoStepOn.value) return 'Off'
      const left = page.me.value?.sign_in?.recovery_left
      return typeof left === 'number'
        ? `On · authenticator app · recovery codes: ${left} left`
        : 'On · authenticator app'
    })

    const providerRows = computed<ProviderRowView[]>(() => {
      const nowSec = Math.floor(Date.now() / 1000)
      return providerIds.map(id => {
        const prov = providers.value.find(p => p.id === id)
        const ident = identities.value.find(i => i.provider.toLowerCase() === id)
        const linked = Boolean(ident)
        const enabled = Boolean(prov?.enabled)
        const isNew = Boolean(ident && nowSec - ident.created_at < 86_400)
        const label = ident?.label || ident?.email || ''
        const subLine = ident
          ? `${label ? `${label} · ` : ''}linked ${dayText(ident.created_at)}`
          : HINTS[id]
        return { id, name: providerNames[id], enabled, linked, isNew, subLine }
      })
    })

    const linkedCount = computed(() => providerRows.value.filter(p => p.linked).length)

    async function load () {
      loadError.value = false
      try {
        const [pk, idents, provs] = await Promise.all([
          accountsApi.passkeys().catch(err => (isMissingEndpoint(err) ? [] : Promise.reject(err))),
          accountsApi.identities().catch(err => (isMissingEndpoint(err) ? [] : Promise.reject(err))),
          getProviders().catch(() => [])
        ])
        passkeys.value = [...pk].sort((a, b) => b.created_at - a.created_at)
        identities.value = idents
        providers.value = provs
      } catch (err) {
        if (isUnauthorized(err) && redirectToSignIn()) return
        loadError.value = true
      }
    }

    async function addPasskey () {
      if (!canPasskeys || addingPasskey.value || page.writesDisabled.value) return
      addingPasskey.value = true
      try {
        const added = await enrollPasskey(page)
        if (!added) return
        if (added.signed_out && redirectToSignIn()) return
        showToast({ kind: 'success', text: 'Passkey added.' })
        await Promise.all([load(), page.refreshMe()])
      } catch (err) {
        if (cancelledPasskey(err)) return
        showToast({ kind: 'error', text: err instanceof ApiProblem ? (err.title || err.detail) : "Couldn't add passkey." })
      } finally {
        addingPasskey.value = false
      }
    }

    function openRename (pk: AccountPasskey) {
      renameTarget.value = pk
      renameDraft.value = pk.name
      renameError.value = ''
    }

    async function saveRename () {
      const target = renameTarget.value
      if (!target) return
      const trimmed = renameDraft.value.trim()
      if (!trimmed) {
        renameError.value = 'Give the passkey a name.'
        return
      }
      if (trimmed.length > 64) {
        renameError.value = 'Keep the name to 64 characters or fewer.'
        return
      }
      savingRename.value = true
      try {
        const res = await page.withReauth(reauth => accountsApi.renamePasskey(target.id, trimmed, reauth), 'Confirm it’s you to rename this passkey.')
        if (!res) return
        renameTarget.value = null
        showToast({ kind: 'success', text: 'Passkey renamed.' })
        await load()
      } catch (err) {
        renameError.value = err instanceof ApiProblem ? (err.detail || err.title) : "Couldn't rename passkey."
      } finally {
        savingRename.value = false
      }
    }

    async function confirmRemovePasskey () {
      const target = removeTarget.value
      if (!target) return
      removingPasskey.value = true
      try {
        const res = await page.withReauth(reauth => accountsApi.removePasskey(target.id, reauth), 'Confirm it’s you to remove this passkey.')
        if (!res) return
        removeTarget.value = null
        if (res.signed_out && redirectToSignIn()) return
        showToast({ kind: 'success', text: 'Passkey removed.' })
        await Promise.all([load(), page.refreshMe()])
      } catch (err) {
        showToast({ kind: 'error', text: err instanceof ApiProblem ? (err.title || err.detail) : "Couldn't remove passkey." })
      } finally {
        removingPasskey.value = false
      }
    }

    watch(passwordOpen, open => {
      if (!open) newPassword.value = ''
    })

    function openPasswordDialog () {
      newPassword.value = ''
      passwordError.value = ''
      passwordOpen.value = true
    }

    async function savePassword () {
      if (newPassword.value.length < 10) {
        passwordError.value = 'Use at least 10 characters.'
        return
      }
      savingPassword.value = true
      passwordError.value = ''
      try {
        const res = await page.withReauth(reauth => accountsApi.changePassword(newPassword.value, reauth), 'Confirm it’s you to change your password.')
        if (!res) return
        passwordOpen.value = false
        showToast({ kind: 'success', text: 'Password changed. Sign in again with your new password.' })
        redirectToSignIn()
      } catch (err) {
        passwordError.value = err instanceof ApiProblem ? (err.detail || err.title) : "Couldn't change password."
      } finally {
        savingPassword.value = false
      }
    }

    async function openTwoStep () {
      totpCode.value = ''
      totpError.value = ''
      recoveryCodes.value = []
      totpSecret.value = ''
      twoStepOpen.value = true
      if (!twoStepOn.value) {
        totpBusy.value = true
        try {
          const res = await page.withReauth(reauth => accountsApi.totpBegin(reauth), 'Confirm it’s you to set up two-step verification.')
          if (!res) {
            twoStepOpen.value = false
            return
          }
          if (res.signed_out) {
            twoStepOpen.value = false
            redirectToSignIn()
            return
          }
          totpUrl.value = res.otpauth_url
          totpSecret.value = res.secret
        } catch (err) {
          totpError.value = err instanceof ApiProblem ? (err.detail || err.title) : "Couldn't start two-step setup."
        } finally {
          totpBusy.value = false
        }
      }
    }

    function showRecoveryCodes (res: { recovery_codes: string[], signed_out?: boolean }) {
      recoveryCodes.value = res.recovery_codes
      signInAfterCodes = !!res.signed_out
      totpSecret.value = ''
      totpUrl.value = ''
      totpCode.value = ''
    }

    async function confirmTwoStep () {
      totpBusy.value = true
      totpError.value = ''
      try {
        const code = totpCode.value.trim()
        const res = await page.withReauth(() => accountsApi.totpConfirm(code), 'Confirm it’s you to turn on two-step verification.')
        if (!res) return
        showRecoveryCodes(res)
        if (signInAfterCodes) return
        showToast({ kind: 'success', text: 'Two-step verification turned on.' })
        await page.refreshMe()
      } catch (err) {
        totpError.value = err instanceof ApiProblem ? (err.detail || err.title) : "That code didn't work."
      } finally {
        totpBusy.value = false
      }
    }

    async function renewCodes () {
      totpBusy.value = true
      totpError.value = ''
      try {
        const res = await page.withReauth(reauth => accountsApi.newRecoveryCodes(reauth), 'Confirm it’s you to generate new recovery codes.')
        if (!res) return
        showRecoveryCodes(res)
        if (signInAfterCodes) return
        await page.refreshMe()
      } catch (err) {
        totpError.value = err instanceof ApiProblem ? (err.detail || err.title) : "Couldn't generate recovery codes."
      } finally {
        totpBusy.value = false
      }
    }

    async function turnOffTwoStep () {
      totpBusy.value = true
      totpError.value = ''
      try {
        const code = totpCode.value.trim()
        const res = await page.withReauth(() => accountsApi.totpOff(code), 'Confirm it’s you to turn off two-step verification.')
        if (!res) return
        twoStepOpen.value = false
        totpCode.value = ''
        if (res.signed_out && redirectToSignIn()) return
        showToast({ kind: 'success', text: 'Two-step verification turned off.' })
        await page.refreshMe()
      } catch (err) {
        totpError.value = err instanceof ApiProblem ? (err.detail || err.title) : "That code didn't work."
      } finally {
        totpBusy.value = false
      }
    }

    async function linkProvider (id: ProviderId) {
      const confirmed = await page.withReauth(async () => true, 'Confirm it’s you to link a sign-in provider.')
      if (!confirmed) return
      try {
        window.sessionStorage.setItem('muon3d.account.link.pending', id)
      } catch {
        // Ignore storage errors.
      }
      startProvider(id, 'link')
    }

    function onProviderBoxClick (p: ProviderRowView) {
      if (p.linked) {
        if (ways.value > 1) unlinkTarget.value = p
      } else if (p.enabled) {
        linkProvider(p.id)
      }
    }

    async function confirmUnlink () {
      const target = unlinkTarget.value
      if (!target) return
      unlinking.value = true
      try {
        const res = await page.withReauth(reauth => accountsApi.unlinkIdentity(target.id, reauth), `Confirm it’s you to unlink ${target.name}.`)
        if (!res) return
        unlinkTarget.value = null
        if (res.signed_out && redirectToSignIn()) return
        showToast({ kind: 'success', text: `${target.name} unlinked.` })
        await Promise.all([load(), page.refreshMe()])
      } catch (err) {
        showToast({ kind: 'error', text: err instanceof ApiProblem ? (err.title || err.detail) : "Couldn't unlink provider." })
      } finally {
        unlinking.value = false
      }
    }

    function handleLinkReturn () {
      const params = new URLSearchParams(window.location.search)
      const linked = params.get('linked')
      const linkError = params.get('link_error')
      if (!linked && !linkError) return
      try {
        window.sessionStorage.removeItem('muon3d.account.link.pending')
      } catch {
        // Ignore storage errors.
      }
      if (linked) {
        const label = providerNames[linked as ProviderId] ?? linked
        showToast({ kind: 'success', text: `${label} linked.` })
      } else if (linkError) {
        const msg = linkError === 'already_linked'
          ? 'That account is already linked to another Muon3D account.'
          : "Couldn't link that provider. Try again."
        showToast({ kind: 'error', text: msg })
      }
      params.delete('linked')
      params.delete('link_error')
      const clean = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`
      window.history.replaceState(null, '', clean)
    }

    onMounted(() => {
      handleLinkReturn()
      load()
    })
    watch(() => page.reloadKey.value, load)

    return {
      page,
      passkeys,
      loadError,
      canPasskeys,
      addingPasskey,
      ways,
      hasPassword,
      twoStepOn,
      approvers,
      removeApprover,
      removingApprover,
      changingLinks,
      linksSupported,
      changeLinks,
      emailLinksOn,
      emailLinksLine,
      passwordLine,
      twoStepLine,
      providerRows,
      linkedCount,
      renameTarget,
      renameDraft,
      renameError,
      savingRename,
      removeTarget,
      removingPasskey,
      passwordOpen,
      newPassword,
      passwordError,
      savingPassword,
      twoStepOpen,
      totpUrl,
      closeTwoStep,
      totpSecret,
      totpCode,
      totpError,
      totpBusy,
      recoveryCodes,
      unlinkTarget,
      unlinking,
      load,
      inferDeviceIcon,
      dayText,
      shortAgo,
      addPasskey,
      openRename,
      saveRename,
      confirmRemovePasskey,
      openPasswordDialog,
      savePassword,
      openTwoStep,
      confirmTwoStep,
      renewCodes,
      turnOffTwoStep,
      linkProvider,
      onProviderBoxClick,
      confirmUnlink
    }
  }
})
</script>

<style scoped>
.sec-wrap {
  display: contents;
}

.a-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.sec-span-12 {
  grid-column: span 12;
}

.sec-col {
  grid-column: span 6;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.sec-h2 {
  margin: 0;
  font: 600 17px / 1.3 var(--m3d-font-title);
}

.sec-muted {
  margin: 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
  line-height: 1.45;
}

.sec-methods.a-card {
  gap: 0;
  padding-block: 8px;
}

.sec-methods .a-row {
  box-sizing: border-box;
  padding-block: 8px;
}

.pk-card {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 64px;
  padding: 0 12px 0 14px;
  border-radius: var(--m3d-radius-md);
  background: var(--m3d-surface);
}

.pk-disc {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--m3d-surface-2);
  color: var(--m3d-text-muted);
}

.pk-text {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.pk-text b {
  font-size: 14px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pk-text span {
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.pk-dots {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 50%;
  background: var(--m3d-surface-2);
  color: var(--m3d-text-muted);
  cursor: pointer;
}

.pk-opt {
  display: flex;
  flex-direction: column;
  width: 100%;
  padding: 8px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--m3d-text);
  font-size: 14px;
  text-align: left;
  cursor: pointer;
}

.pk-opt:hover:not(.pk-opt--dis) {
  background: var(--m3d-hover);
}

.pk-opt--danger {
  color: var(--m3d-danger);
}

.pk-opt--dis {
  opacity: 0.45;
  cursor: not-allowed;
}

.pk-add {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 64px;
  padding: 10px 14px;
  border: 1px dashed var(--m3d-border-strong);
  border-radius: var(--m3d-radius-md);
  background: transparent;
  color: var(--m3d-text);
  font: 600 14px / 1 var(--m3d-font-sans);
  cursor: pointer;
  text-align: left;
}

.pk-add:hover:not(.pk-add--dis) {
  background: var(--m3d-hover);
}

.pk-add--dis {
  opacity: 0.5;
  cursor: not-allowed;
}

.pk-add__disc {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border: 1px dashed var(--m3d-border-strong);
  border-radius: 50%;
  color: var(--m3d-accent);
}

.prov-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.prov-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 12px 8px;
  border: 1px solid var(--m3d-border);
  border-radius: var(--m3d-radius-float);
  background: var(--m3d-surface-2);
  color: var(--m3d-text);
  cursor: pointer;
}

.prov-box--soon {
  opacity: 0.45;
  cursor: default;
}

.prov-box__name {
  font: 600 12px / 1.2 var(--m3d-font-sans);
}

.prov-box__cap {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--m3d-text-muted);
  font-size: 11px;
}

.prov-box__cap--accent {
  color: var(--m3d-accent-text);
  font-weight: 600;
}

.prov-list {
  display: flex;
  flex-direction: column;
}

.prov-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 58px;
  padding: 8px 0;
  border-top: 1px solid var(--m3d-border);
}

.prov-row:first-child {
  border-top: 0;
}

.prov-mark {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: var(--m3d-surface-2);
}

.prov-info {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.prov-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
}

.prov-new {
  padding: 2px 7px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-accent-soft);
  color: var(--m3d-accent-text);
  font: 600 11px / 1 var(--m3d-font-sans);
}

.prov-sub {
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.dlg-copy {
  margin: 0;
}

.totp-secret {
  display: block;
  padding: 10px 12px;
  border-radius: var(--m3d-radius-sm);
  background: var(--m3d-surface-2);
  color: var(--m3d-text);
  font: 500 13px / 1.4 var(--m3d-font-mono);
  word-break: break-all;
}

.rec-codes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.rec-codes code {
  padding: 6px 10px;
  border-radius: var(--m3d-radius-sm);
  background: var(--m3d-surface-2);
  color: var(--m3d-text);
  font: 500 13px / 1.3 var(--m3d-font-mono);
  text-align: center;
}

@media (max-width: 1099px) {
  .sec-col,
  .sec-span-12 {
    grid-column: 1 / -1;
  }
}

@media (max-width: 599px) {
  .prov-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
