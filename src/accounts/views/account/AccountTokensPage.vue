<template>
  <div class="tok-wrap">
    <header class="tok-header">
      <div>
        <h1 class="tok-title">
          API &amp; tokens
        </h1>
        <p class="tok-lead">
          Personal access tokens let your own scripts and tools use the Muon3D API as you. Give each one only what it needs, and an end date.
        </p>
      </div>
      <AButton
        v-if="loaded && !loadError && groups.length"
        variant="primary"
        size="sm"
        icon="plus"
        write
        data-tid="tokens-make"
        @click="openMake"
      >
        Create token
      </AButton>
    </header>

    <AErrorCard
      v-if="loadError"
      class="tok-span-12"
      @retry="load"
    />

    <template v-else>
      <ACard
        class="tok-span-12"
        data-tid="tokens-card"
      >
        <AEmpty
          v-if="loaded && !tokens.length"
          title="No tokens yet"
          :line="groups.length ? 'Create one for a script or tool that should use the Muon3D API as you.' : ''"
        />

        <div
          v-else-if="tokens.length"
          class="tok-table-wrap"
        >
          <table
            class="tok-table"
            aria-label="Personal access tokens"
          >
            <colgroup>
              <col class="tok-col-name">
              <col class="tok-col-access">
              <col class="tok-col-created">
              <col class="tok-col-used">
              <col class="tok-col-expiry">
              <col class="tok-col-action">
            </colgroup>
            <thead>
              <tr>
                <th>Name</th>
                <th>Can use</th>
                <th>Created</th>
                <th>Last used</th>
                <th>Expires</th>
                <th class="tok-th-act">
                  <span class="a-sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in rows"
                :key="row.id"
                :class="{ 'tok-row--ended': row.ended, 'tok-row--new': row.isNew }"
                data-tid="token-row"
              >
                <td>
                  <span class="tok-name">{{ row.name }}</span>
                  <code class="tok-id">{{ row.id4 }}</code>
                </td>
                <td data-label="Can use">
                  <span
                    class="tok-scope"
                    :class="{ 'tok-scope--all': row.full }"
                  >{{ row.scope }}</span>
                  <small :title="row.canUse">{{ row.canUse }}</small>
                </td>
                <td data-label="Created">
                  {{ row.created }}
                </td>
                <td data-label="Last used">
                  {{ row.lastUsed }}
                  <small
                    v-if="row.usedBy"
                    :title="row.usedBy"
                  >{{ row.usedBy }}</small>
                </td>
                <td data-label="Expires">
                  <span :class="{ 'tok-soon': row.soon }">
                    <AIcon
                      v-if="row.soon"
                      name="triangle-alert"
                      :size="13"
                    />
                    {{ row.expires }}
                  </span>
                  <small v-if="row.endDate">{{ row.endDate }}</small>
                </td>
                <td class="tok-act">
                  <AButton
                    v-if="!row.ended"
                    icon="rotate-cw"
                    size="sm"
                    write
                    :data-tid="`token-rotate-${row.id}`"
                    @click="openRotate(row.token)"
                  >
                    Rotate
                  </AButton>
                  <AButton
                    size="sm"
                    variant="danger"
                    write
                    :data-tid="`token-revoke-${row.id}`"
                    @click="revoking = row.token"
                  >
                    {{ row.ended ? 'Remove' : 'Revoke' }}
                  </AButton>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </ACard>

      <ACard class="tok-span-12 tok-info">
        <AIcon
          name="info"
          :size="20"
        />
        <p>
          <b>A token can never do more than you can,</b> and only the parts you picked.
          See token changes in <a href="/account">Recent activity</a>.
          Apps made by other companies are under <a href="/account/apps">Connected apps</a>.
        </p>
        <span
          v-if="limit"
          class="tok-count"
          data-tid="tokens-count"
        >{{ activeCount }} of {{ limit }} tokens.</span>
      </ACard>
    </template>

    <!-- 6.7′ Create, then 6.7″ the token, shown once -->
    <ASheet
      icon="key-round"
      :open="sheet !== null"
      :title="fresh ? (rotatedName ? 'Copy your new secret now' : 'Copy your token now') : 'Create a token'"
      :eyebrow="fresh ? (rotatedName ? 'Rotated' : 'New token · Created') : 'API access'"
      :width="600"
      :before-close="beforeClose"
      @close="closeSheet"
    >
      <form
        v-if="!fresh"
        id="tok-form"
        class="tok-form"
        data-tid="tokens-form"
        @submit.prevent="create"
      >
        <p class="tok-intro">
          Give the tool only the access it needs. You’ll see the token only once.
        </p>
        <label class="tok-field">
          <span class="tok-label">Name</span>
          <input
            v-model="name"
            class="tok-input"
            type="text"
            placeholder="For example, Print queue bot"
            autocomplete="off"
            data-tid="tokens-name"
            @input="nameTouched = true"
          >
          <span
            v-if="nameTouched && nameError"
            class="tok-error"
            role="alert"
          >{{ nameError }}</span>
        </label>

        <div class="tok-field">
          <span class="tok-label">Expires</span>
          <ASegmented
            :value="days"
            :options="expiries"
            label="Expires"
            @input="days = $event"
          />
          <template v-if="days === customValue">
            <label
              class="tok-label"
              for="tok-days"
            >Days from today</label>
            <input
              id="tok-days"
              v-model="customText"
              class="tok-input tok-input--short"
              type="text"
              inputmode="numeric"
              autocomplete="off"
              :aria-invalid="customError ? 'true' : undefined"
              data-tid="tokens-days"
            >
            <span
              v-if="customError"
              class="tok-error"
              role="alert"
              data-tid="tokens-days-error"
            >{{ customError }}</span>
          </template>
          <span
            v-if="noExpiry"
            class="tok-warn"
            role="alert"
            data-tid="tokens-expiry-warning"
          >No expiry. This token keeps working until you revoke it. Choose an end date when you can.</span>
          <span
            v-else-if="!customError"
            class="tok-note"
          >Ends {{ endDate }}. We email you a week before.</span>
        </div>

        <fieldset class="tok-field tok-fieldset">
          <legend class="tok-label">
            Where it works
          </legend>
          <div class="tok-apps">
            <label
              v-for="app in apps"
              :key="app.id"
              class="tok-app"
              :class="{ 'tok-app--on': chosenApps.includes(app.id) }"
            >
              <input
                v-model="chosenApps"
                type="checkbox"
                :value="app.id"
                :data-tid="`tokens-app-${app.id}`"
              >
              <AIcon
                :name="app.icon"
                :size="17"
              />
              <span>{{ app.label }}</span>
              <AIcon
                v-if="chosenApps.includes(app.id)"
                name="check"
                :size="13"
              />
            </label>
          </div>
          <span class="tok-note">Choosing an app suggests permissions. You can change them below.</span>
        </fieldset>

        <fieldset
          v-if="showPrinters"
          class="tok-field tok-fieldset"
          data-tid="tokens-printers"
        >
          <legend class="tok-label">
            Which printers
          </legend>
          <label class="tok-check">
            <input
              v-model="printerMode"
              type="radio"
              value="all"
              data-tid="tokens-printers-all"
            >
            <span>All my printers ({{ ownedPrinters.length }})</span>
          </label>
          <label class="tok-check">
            <input
              v-model="printerMode"
              type="radio"
              value="some"
              data-tid="tokens-printers-some"
            >
            <span>Only some</span>
          </label>
          <div
            v-if="printerMode === 'some'"
            class="tok-group"
          >
            <label
              v-for="printer in ownedPrinters"
              :key="printer.id"
              class="tok-check"
            >
              <input
                v-model="chosenPrinters"
                type="checkbox"
                :value="printer.id"
                :data-tid="`tokens-printer-${printer.id}`"
              >
              <span>{{ printer.name }}</span>
            </label>
          </div>
          <span
            v-if="printerError"
            class="tok-error"
            role="alert"
            data-tid="tokens-printers-error"
          >{{ printerError }}</span>
          <span
            v-else-if="printerMode === 'all' && writesFiles"
            class="tok-note"
          >Printers you link later are not included.</span>
        </fieldset>

        <fieldset class="tok-field tok-fieldset">
          <legend class="tok-label">
            What it can do
          </legend>
          <div class="tok-permissions">
            <div
              v-for="group in groups"
              :key="group.name"
              class="tok-group"
              role="group"
              :aria-label="group.name"
            >
              <div class="tok-group-head">
                <b>{{ group.name }}</b>
                <span class="tok-selected">{{ group.selected }} of {{ group.items.length }}</span>
              </div>
              <div
                v-for="p in group.items"
                :key="p.id"
              >
                <label class="tok-check">
                  <input
                    type="checkbox"
                    :value="p.id"
                    :checked="chosenPermissions.includes(p.id)"
                    :data-tid="`tokens-perm-${p.id}`"
                    @change="choosePermission(p.id, $event)"
                  >
                  <span>{{ p.label }} <em>{{ p.help }}</em>
                    <small
                      v-if="sources[p.id] && chosenPermissions.includes(p.id)"
                      class="tok-from"
                      data-tid="tokens-from"
                    >from {{ sources[p.id].join(', ') }}</small>
                  </span>
                </label>
              </div>
            </div>
          </div>
          <span
            v-if="strong"
            class="tok-confirm"
          >
            <AIcon
              name="shield"
              :size="17"
            />
            Making a token like this needs a fresh two-step code.
          </span>
        </fieldset>

        <p
          class="tok-summary"
          aria-live="polite"
          data-tid="tokens-summary"
        >
          {{ summary }}
        </p>
        <p
          v-if="formError"
          class="tok-error"
          role="alert"
          data-tid="tokens-form-error"
        >
          {{ formError }}
        </p>
      </form>

      <div
        v-else
        class="tok-fresh"
        data-tid="tokens-fresh"
      >
        <p class="tok-lead">
          This is the only time it is shown. Put it straight into your script's secret store or a password manager.
        </p>
        <div class="tok-secret">
          <code
            ref="secretEl"
            class="tok-secret__text"
            aria-label="Your new token"
            data-tid="tokens-secret"
          >{{ fresh.token }}</code>
          <AButton
            variant="primary"
            size="sm"
            :icon="copied ? 'check' : 'copy'"
            data-tid="tokens-copy"
            @click="copy"
          >
            {{ copied ? 'Copied' : 'Copy' }}
          </AButton>
        </div>
        <span
          v-if="copied || copyFailed"
          class="tok-note"
          role="status"
          data-tid="tokens-copy-status"
        >{{ copied ? 'Token copied' : `Press ${copyKey} to copy` }}</span>
        <p class="tok-warn">
          If you lose it, it can't be shown again. Rotate the token to get a new secret.
        </p>
        <dl class="tok-dl">
          <dt>Name</dt>
          <dd>{{ fresh.name }}</dd>
          <dt>Can use</dt>
          <dd>{{ freshSummary }}</dd>
          <dt>Expires</dt>
          <dd>{{ freshExpires }}</dd>
          <template v-if="rotatedName">
            <dt>Old secret</dt>
            <dd data-tid="tokens-old-secret">
              {{ graceLine }}
            </dd>
          </template>
        </dl>
        <span class="tok-label">Try it</span>
        <pre
          class="tok-pre"
          data-tid="tokens-try"
        >{{ tryIt }}</pre>
      </div>

      <template #footer>
        <template v-if="!fresh">
          <span class="tok-listed">
            {{ chosenPermissions.length }} {{ chosenPermissions.length === 1 ? 'permission' : 'permissions' }}
            <template v-if="!customError"> · {{ noExpiry ? 'No expiry' : 'ends ' + endDate }}</template>
          </span>
          <AButton
            :disabled="making"
            @click="sheetClose"
          >
            Cancel
          </AButton>
          <AButton
            variant="primary"
            type="submit"
            form="tok-form"
            :loading="making"
            write
            :disabled="!ready || making"
            data-tid="tokens-create"
          >
            Create token
          </AButton>
        </template>
        <div
          v-else-if="confirmingClose"
          class="tok-guard"
          role="alertdialog"
          aria-label="Close without saving?"
          data-tid="tokens-close-guard"
        >
          <span class="tok-guard__text">Close without saving? The token can't be shown again.</span>
          <AButton
            data-tid="tokens-keep-open"
            @click="keepOpen"
          >
            Keep it open
          </AButton>
          <AButton
            variant="danger"
            data-tid="tokens-close-anyway"
            @click="closeAnyway"
          >
            Close
          </AButton>
        </div>
        <template v-else>
          <span class="tok-listed">Listed from now on as {{ freshId }}</span>
          <AButton
            variant="primary"
            data-tid="tokens-done"
            @click="saved"
          >
            I've saved it
          </AButton>
        </template>
      </template>
    </ASheet>

    <ADialog
      :open="rotating !== null"
      eyebrow="Rotate token"
      :persistent="rotatingBusy"
      :title="rotating ? `Rotate “${rotating.name}”?` : ''"
      @close="rotating = null"
    >
      <p>You get a new secret, shown once. The token keeps its name, what it can do and when it ends.</p>
      <fieldset class="tok-field tok-grace">
        <legend class="tok-label">
          The old secret keeps working for
        </legend>
        <label
          class="tok-radio"
          :class="{ 'tok-radio--on': grace === '24' }"
        >
          <input
            v-model="grace"
            type="radio"
            name="grace"
            value="24"
            data-tid="tokens-grace-day"
          >
          <span>
            <b>24 hours</b>
            <span>{{ tomorrow }} so you have time to update your scripts.</span>
          </span>
        </label>
        <label
          class="tok-radio"
          :class="{ 'tok-radio--on': grace === '0' }"
        >
          <input
            v-model="grace"
            type="radio"
            name="grace"
            value="0"
            data-tid="tokens-grace-now"
          >
          <span>
            <b>No grace period</b>
            <span>Stop the old secret now.</span>
          </span>
        </label>
        <details>
          <summary>{{ grace === '24' || grace === '0' || graceFieldError ? 'Custom hours' : grace + ' hours' }}</summary>
          <label
            class="tok-label"
            for="tok-grace"
          >Hours</label>
          <input
            id="tok-grace"
            v-model="grace"
            class="tok-input tok-input--short"
            type="number"
            min="0"
            :max="graceMax"
            inputmode="numeric"
            data-tid="tokens-grace"
          >
        </details>
        <span
          v-if="graceFieldError"
          class="tok-error"
          role="alert"
          data-tid="tokens-grace-help"
        >{{ graceFieldError }}</span>
      </fieldset>
      <template #actions>
        <AButton
          data-dialog-cancel
          :disabled="rotatingBusy"
          @click="rotating = null"
        >
          Cancel
        </AButton>
        <AButton
          variant="primary"
          :loading="rotatingBusy"
          :disabled="Boolean(graceFieldError)"
          data-tid="tokens-rotate-confirm"
          @click="rotate"
        >
          Rotate
        </AButton>
      </template>
    </ADialog>

    <ADialog
      :open="revoking !== null"
      eyebrow="Revoke token"
      :title="revoking ? `Revoke “${revoking.name}”?` : ''"
      danger
      @close="revoking = null"
    >
      <p>Anything using it stops working at once. This can't be undone.</p>
      <template #actions>
        <AButton
          data-dialog-cancel
          @click="revoking = null"
        >
          Cancel
        </AButton>
        <AButton
          variant="danger"
          :loading="revokingBusy"
          data-tid="tokens-revoke-confirm"
          @click="revoke"
        >
          Revoke
        </AButton>
      </template>
    </ADialog>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  accountsApi,
  ApiProblem,
  isMissingEndpoint,
  isUnauthorized,
  redirectToSignIn,
  type AccountToken,
  type CreatedAccountToken
} from '../../services/account-api'
import {
  canCreate,
  CUSTOM_EXPIRY,
  customDays,
  customDaysError,
  DEFAULT_EXPIRY_DAYS,
  DEFAULT_GRANTABLE,
  endsOn,
  EXPIRY_CHOICES,
  GRACE_DEFAULT_HOURS,
  GRACE_MAX_HOURS,
  graceEndText,
  graceError,
  expiryText,
  lastUsedText,
  MAX_TOKEN_PRINTERS,
  needsSecondFactor,
  permissionSources,
  printerChoiceError,
  printerPickerApplies,
  summaryText,
  TOKEN_APPS,
  TOKEN_GROUPS,
  TOKEN_PERMISSIONS,
  tryItCommand,
  validName,
  writesPrinters,
  type TokenAppId
} from '../../services/token-axes'
import { dayText } from '../../services/account-models'
import AIcon from '../../ui/AIcon.vue'
import AButton from '../../ui/AButton.vue'
import ACard from '../../ui/ACard.vue'
import ADialog from '../../ui/ADialog.vue'
import AEmpty from '../../ui/AEmpty.vue'
import AErrorCard from '../../ui/AErrorCard.vue'
import ASegmented from '../../ui/ASegmented.vue'
import ASheet from '../../ui/ASheet.vue'
import { showToast } from '../../ui/toast'
import { useAccountPage } from './page-state'

const DEFAULT_APPS: TokenAppId[] = ['cli']

function tokenLabel (token: AccountToken): string {
  return token.last4 ? `mpat_…${token.last4.slice(-4)}` : `${token.prefix.slice(0, 8)}…`
}

/** What the console said, in the page's words. */
function failure (err: unknown): string {
  if (err instanceof ApiProblem) {
    if (err.code === 'too_many_tokens') return err.detail || 'You have too many tokens. Revoke one you no longer use.'
    if (err.status === 429) {
      const minutes = err.retryAfterS ? Math.max(1, Math.ceil(err.retryAfterS / 60)) : null
      return `You've made a lot of tokens in the last hour. Try again${minutes ? ` in ${minutes} minute${minutes === 1 ? '' : 's'}` : ' later'}.`
    }
    if (err.code === 'printer_ids_required') return `Name the printers this token may use: you have more than ${MAX_TOKEN_PRINTERS}.`
    if (err.code === 'unknown_printer') return 'One of those printers is not on your account any more. Reopen the list and pick again.'
    if (err.code === 'scope_exceeds_session') return 'Your current sign-in can\'t give a token one of those permissions. Sign in again and try once more.'
    return err.title || err.detail || "Couldn't make the token."
  }
  return "Couldn't make the token."
}

export default defineComponent({
  name: 'AccountTokensPage',
  components: { AIcon, AButton, ACard, ADialog, AEmpty, AErrorCard, ASegmented, ASheet },
  setup () {
    const page = useAccountPage()
    const tokens = ref<AccountToken[]>([])
    const limit = ref<number | null>(null)
    const loaded = ref(false)
    const loadError = ref(false)

    const sheet = ref<'make' | null>(null)
    const name = ref('')
    const nameTouched = ref(false)
    const days = ref(String(DEFAULT_EXPIRY_DAYS))
    const chosenApps = ref<TokenAppId[]>([...DEFAULT_APPS])
    const grantable = ref<string[]>(DEFAULT_GRANTABLE)
    const allowNoExpiry = ref(false)
    const overrides = ref<Record<string, boolean>>({})
    const sources = computed(() => permissionSources(chosenApps.value, grantable.value))
    const chosenPermissions = computed(() => TOKEN_PERMISSIONS
      .map(p => p.id)
      .filter(id => grantable.value.includes(id) && (overrides.value[id] ?? Boolean(sources.value[id]))))

    function choosePermission (id: string, event: Event) {
      overrides.value = { ...overrides.value, [id]: (event.target as HTMLInputElement).checked }
    }
    const making = ref(false)
    const formError = ref('')

    /** The token just made, with its secret: here only until the person says they have saved it. */
    const fresh = ref<CreatedAccountToken | null>(null)
    const copied = ref(false)
    const copyFailed = ref(false)
    const confirmingClose = ref(false)
    const secretEl = ref<HTMLElement>()
    let copiedTimer: ReturnType<typeof setTimeout> | null = null

    const rotating = ref<AccountToken | null>(null)
    const rotatingBusy = ref(false)
    const grace = ref(String(GRACE_DEFAULT_HOURS))
    /** Set while the sheet shows a rotated secret rather than a new token. */
    const rotatedName = ref('')
    const graceLine = ref('')
    const tomorrow = ref('')
    const graceFieldError = computed(() => graceError(grace.value.trim() === '' ? Number.NaN : Number(grace.value)))

    const newId = ref('')
    let newTimer: ReturnType<typeof setTimeout> | null = null

    const revoking = ref<AccountToken | null>(null)
    const revokingBusy = ref(false)

    const choice = computed(() => ({ apps: chosenApps.value, permissions: chosenPermissions.value }))
    const nameError = computed(() => validName(name.value))
    const noExpiry = computed(() => days.value === 'never' && allowNoExpiry.value)
    const ready = computed(() => canCreate(name.value, choice.value) && (noExpiry.value || expiryDays.value !== null) && !printerError.value)
    const strong = computed(() => needsSecondFactor(chosenPermissions.value))
    const summary = computed(() => summaryText(choice.value))
    const printerMode = ref<'all' | 'some'>('all')
    const chosenPrinters = ref<string[]>([])
    const ownedPrinters = computed(() => page.printers.value)
    const showPrinters = computed(() => ownedPrinters.value.length > 0 && printerPickerApplies(chosenPermissions.value))
    const writesFiles = computed(() => writesPrinters(chosenPermissions.value))
    const printerError = computed(() => (showPrinters.value
      ? printerChoiceError(printerMode.value, chosenPrinters.value.length, ownedPrinters.value.length, chosenPermissions.value)
      : ''))
    const customText = ref('')
    const expiryDays = computed(() => customDays(days.value === CUSTOM_EXPIRY ? customText.value : days.value))
    const expiries = computed(() => [
      ...EXPIRY_CHOICES,
      { value: CUSTOM_EXPIRY, label: 'Custom' },
      ...(allowNoExpiry.value ? [{ value: 'never', label: 'No expiry', icon: 'triangle-alert' as const }] : [])
    ])
    const customError = computed(() => (days.value === CUSTOM_EXPIRY ? customDaysError(customText.value) : ''))
    const endDate = computed(() => endsOn(expiryDays.value ?? 0))
    const groups = computed(() => TOKEN_GROUPS.map(name => {
      const items = TOKEN_PERMISSIONS.filter(p => p.group === name && grantable.value.includes(p.id))
      return { name, items, selected: items.filter(p => chosenPermissions.value.includes(p.id)).length }
    }).filter(group => group.items.length))
    const copyKey = computed(() => (/Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? '⌘C' : 'Ctrl+C'))

    const activeCount = computed(() => tokens.value.filter(t => t.status === 'active').length)
    const rows = computed(() => tokens.value.map(t => {
      const expires = expiryText(t)
      return {
        id: t.id,
        token: t,
        name: t.name,
        id4: tokenLabel(t),
        full: t.scope === 'everything',
        scope: t.scope === 'everything' ? 'Everything' : t.scope === 'apps' ? 'Certain apps' : t.permissions?.length ? 'Certain permissions' : 'Older token',
        canUse: t.scope === 'everything' ? 'Full account' : canUseText(t),
        created: t.created_at ? dayText(t.created_at) : '—',
        lastUsed: lastUsedText(t),
        usedBy: t.last_used_at ? [t.last_used_place, t.last_used_client].filter(Boolean).join(' · ') : '',
        expires: t.expires_at === null && t.status === 'active' ? 'No expiry' : expires.text,
        endDate: t.expires_at ? endsOn(0, t.expires_at * 1000) : '',
        soon: expires.soon && t.status === 'active',
        isNew: t.id === newId.value,
        ended: t.status !== 'active'
      }
    }))

    const freshSummary = computed(() => (fresh.value ? canUseText(fresh.value) : ''))
    const freshExpires = computed(() => (fresh.value ? (fresh.value.expires_at ? endsOn(0, fresh.value.expires_at * 1000) : 'No expiry') : ''))
    const freshId = computed(() => fresh.value ? tokenLabel(fresh.value) : '')
    const tryIt = computed(() => tryItCommand(fresh.value?.permissions ?? chosenPermissions.value))

    function canUseText (t: AccountToken): string {
      if (t.scope === 'everything') return 'Everything'
      if (t.scope === 'apps' && Array.isArray(t.apps) && !t.permissions?.length) {
        return t.apps.map(id => TOKEN_APPS.find(app => app.id === id)?.label ?? id).join(', ')
      }
      if (t.permissions?.length) {
        return summaryText({
          apps: Array.isArray(t.apps) ? (t.apps as TokenAppId[]) : TOKEN_APPS.map(a => a.id),
          permissions: t.permissions
        }).replace(/^Works in /, '')
      }
      return 'Older token'
    }

    // Both the list and shell refreshes can replace this page. Keep a one-time result
    // visible until it is acknowledged, then resume the normal sign-in or error path.
    let pendingError: unknown
    function deferLoadError (err: unknown) {
      if (!fresh.value) return false
      if (!isUnauthorized(pendingError)) pendingError = err
      return true
    }

    async function load () {
      loadError.value = false
      try {
        const res = await accountsApi.tokens()
        tokens.value = res.tokens
        limit.value = res.limit
        grantable.value = Array.isArray(res.grantable_permissions) ? res.grantable_permissions : DEFAULT_GRANTABLE
        allowNoExpiry.value = res.allow_no_expiry === true
        loaded.value = true
      } catch (err) {
        if (isUnauthorized(err)) return page.reportFirstLoadError(err)
        if (isMissingEndpoint(err)) {
          tokens.value = []
          grantable.value = []
          loaded.value = true
          return
        }
        loadError.value = true
      }
    }

    function openMake () {
      name.value = ''
      nameTouched.value = false
      days.value = String(DEFAULT_EXPIRY_DAYS)
      customText.value = ''
      chosenApps.value = [...DEFAULT_APPS]
      overrides.value = {}
      printerMode.value = 'all'
      chosenPrinters.value = []
      formError.value = ''
      page.refreshPrinters().catch(() => {})
      sheet.value = 'make'
    }

    async function create () {
      nameTouched.value = true
      if (!ready.value || making.value || page.writesDisabled.value) return
      making.value = true
      formError.value = ''
      try {
        const body = {
          name: name.value.trim(),
          expires_in_days: expiryDays.value,
          apps: [...chosenApps.value],
          permissions: [...chosenPermissions.value],
          ...(showPrinters.value && printerMode.value === 'some' ? { printer_ids: [...chosenPrinters.value] } : {})
        }
        const made = await page.withReauth(
          reauth => accountsApi.createToken(body, reauth),
          'Confirm it’s you to make a token.'
        )
        if (!made) return
        copied.value = false
        copyFailed.value = false
        confirmingClose.value = false
        fresh.value = made
        await load()
      } catch (err) {
        if (isUnauthorized(err)) return redirectToSignIn()
        formError.value = failure(err)
      } finally {
        making.value = false
      }
    }

    async function copy () {
      if (!fresh.value) return
      try {
        await navigator.clipboard.writeText(fresh.value.token)
        copied.value = true
        copyFailed.value = false
        if (copiedTimer) clearTimeout(copiedTimer)
        copiedTimer = setTimeout(() => { copied.value = false }, 2000)
      } catch {
        copied.value = false
        copyFailed.value = true
        const code = secretEl.value
        if (code) {
          const range = document.createRange()
          range.selectNodeContents(code)
          const selection = window.getSelection()
          selection?.removeAllRanges()
          selection?.addRange(range)
        }
      }
    }

    /** The secret is gone once the sheet closes: state, selection and timers. */
    function forget () {
      fresh.value = null
      rotatedName.value = ''
      graceLine.value = ''
      copied.value = false
      copyFailed.value = false
      confirmingClose.value = false
      if (copiedTimer) clearTimeout(copiedTimer)
      copiedTimer = null
      window.getSelection()?.removeAllRanges()
    }

    function closeSheet () {
      const madeId = fresh.value?.id
      forget()
      sheet.value = null
      if (madeId) highlight(madeId)
      if (pendingError) {
        const err = pendingError
        pendingError = undefined
        page.reportFirstLoadError(err)
      }
    }

    /** The row just made or rotated glows for a few seconds, so it is easy to find in the list. */
    function highlight (id: string) {
      newId.value = id
      if (newTimer) clearTimeout(newTimer)
      newTimer = setTimeout(() => { newId.value = '' }, 6000)
    }

    function sheetClose () {
      if (!making.value) closeSheet()
    }

    /** ×, Escape and the scrim ask first while a secret is on screen (E04 11.2). */
    function beforeClose (): boolean {
      if (making.value) return false
      if (!fresh.value) return true
      confirmingClose.value = true
      return false
    }

    function keepOpen () {
      confirmingClose.value = false
    }

    function closeAnyway () {
      closeSheet()
    }

    function saved () {
      const made = fresh.value?.name
      closeSheet()
      if (made) showToast({ kind: 'success', text: `“${made}” is ready.` })
    }

    function onUnload (event: BeforeUnloadEvent) {
      if (!fresh.value) return
      event.preventDefault()
      event.returnValue = ''
    }

    function openRotate (token: AccountToken) {
      grace.value = String(GRACE_DEFAULT_HOURS)
      tomorrow.value = graceEndText(Math.floor(Date.now() / 1000) + GRACE_DEFAULT_HOURS * 3600)
      rotating.value = token
    }

    async function rotate () {
      const target = rotating.value
      if (!target || graceFieldError.value || rotatingBusy.value) return
      rotatingBusy.value = true
      try {
        const hours = Number(grace.value)
        const made = await page.withReauth(
          reauth => accountsApi.rotateToken(target.id, hours, reauth),
          'Confirm it’s you to rotate this token.'
        )
        if (!made) return
        rotating.value = null
        copied.value = false
        copyFailed.value = false
        confirmingClose.value = false
        rotatedName.value = target.name
        graceLine.value = graceEndText(made.grace_until)
        fresh.value = made
        sheet.value = 'make'
        await load()
      } catch (err) {
        if (isUnauthorized(err)) return redirectToSignIn()
        showToast({ kind: 'error', text: err instanceof ApiProblem ? (err.title || err.detail) : "Couldn't rotate the token." })
      } finally {
        rotatingBusy.value = false
      }
    }

    async function revoke () {
      const target = revoking.value
      if (!target) return
      revokingBusy.value = true
      try {
        await accountsApi.revokeToken(target.id)
        revoking.value = null
        await load()
        showToast({ kind: 'success', text: `“${target.name}” revoked.` })
      } catch (err) {
        if (isUnauthorized(err)) return redirectToSignIn()
        showToast({ kind: 'error', text: err instanceof ApiProblem ? (err.title || err.detail) : "Couldn't revoke the token." })
      } finally {
        revokingBusy.value = false
      }
    }

    watch(fresh, value => {
      if (value) window.addEventListener('beforeunload', onUnload)
      else window.removeEventListener('beforeunload', onUnload)
    })
    watch(confirmingClose, async value => {
      if (!value) return
      await nextTick()
      document.querySelector<HTMLElement>('[data-tid="tokens-keep-open"]')?.focus()
    })

    onMounted(() => {
      page.deferLoadError = deferLoadError
      load()
    })
    watch(() => page.reloadKey.value, load)
    onBeforeUnmount(() => {
      if (page.deferLoadError === deferLoadError) delete page.deferLoadError
      // The secret goes with the page.
      forget()
      if (newTimer) clearTimeout(newTimer)
      window.removeEventListener('beforeunload', onUnload)
    })

    return {
      tokens,
      limit,
      loaded,
      loadError,
      rows,
      activeCount,
      sheet,
      name,
      nameTouched,
      nameError,
      days,
      printerMode,
      chosenPrinters,
      ownedPrinters,
      showPrinters,
      writesFiles,
      printerError,
      customText,
      customError,
      customValue: CUSTOM_EXPIRY,
      chosenApps,
      chosenPermissions,
      making,
      formError,
      ready,
      strong,
      summary,
      endDate,
      groups,
      apps: TOKEN_APPS.map(app => ({
        ...app,
        icon: { control: 'printer', slicer: 'layers', library: 'library', app: 'smartphone', cli: 'terminal' }[app.id]
      })),
      expiries,
      noExpiry,
      sources,
      choosePermission,
      fresh,
      freshSummary,
      freshExpires,
      freshId,
      tryIt,
      copied,
      copyFailed,
      copyKey,
      confirmingClose,
      secretEl,
      rotating,
      rotatingBusy,
      grace,
      graceMax: GRACE_MAX_HOURS,
      graceFieldError,
      rotatedName,
      graceLine,
      tomorrow,
      openRotate,
      rotate,
      revoking,
      revokingBusy,
      load,
      openMake,
      create,
      copy,
      closeSheet,
      sheetClose,
      beforeClose,
      keepOpen,
      closeAnyway,
      saved,
      revoke
    }
  }
})
</script>

<style scoped>
.tok-wrap { display: contents; }

.tok-header, .tok-span-12 { grid-column: 1 / -1; }
.tok-header { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.tok-title { font: 600 20px / 26px var(--m3d-font-sans); margin: 0 0 6px; }
.tok-lead { color: var(--m3d-text-muted); font-size: 14px; margin: 0; max-width: 74ch; }
.tok-table { width: 100%; border-collapse: collapse; font-size: 13px; table-layout: fixed; }
.tok-col-name { width: 15%; }
.tok-col-access { width: 23%; }
.tok-col-created { width: 10%; }
.tok-col-expiry { width: 14%; }
.tok-col-action { width: 192px; }

.tok-table thead th {
  height: 36px;
  padding: 0 8px;
  border-bottom: 1px solid var(--m3d-border-strong);
  color: var(--m3d-text-muted);
  font: 500 12px / 1 var(--m3d-font-sans);
  text-align: left;
}

.tok-table tbody td {
  padding: 10px 8px;
  border-bottom: 1px solid var(--m3d-border);
  vertical-align: middle;
  line-height: 17px;
  overflow-wrap: anywhere;
}

.tok-table small {
  display: block;
  margin-top: 3px;
  color: var(--m3d-text-muted);
  font-size: 12px;
}

.tok-scope {
  display: inline-block;
  font: 600 11px / 20px var(--m3d-font-sans);
  padding: 0 8px;
  border-radius: var(--m3d-radius-pill);
  color: var(--m3d-accent-text);
  background: var(--m3d-accent-soft);
}

.tok-scope--all {
  background: color-mix(in srgb, var(--m3d-warning) 13%, transparent);
  color: color-mix(in srgb, var(--m3d-warning) 70%, var(--m3d-text));
}

.tok-act .a-btn + .a-btn { margin-left: 6px; }
.tok-info a { color: var(--m3d-accent-text); }
.tok-table tbody tr:last-child td { border-bottom: 0; }
.tok-row--ended { color: var(--m3d-text-muted); }
.tok-th-act, .tok-act { text-align: right; }
.tok-name { display: block; font-weight: 600; }
.tok-id { color: var(--m3d-text); font: 12px var(--m3d-font-mono); }
.tok-soon { color: color-mix(in srgb, var(--m3d-warning) 72%, var(--m3d-text)); }
.tok-soon svg { vertical-align: -2px; }
.a-card.tok-info {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: start;
  gap: 14px;
  font: 400 13px / 20px var(--m3d-font-sans);
  color: var(--m3d-text-muted);
}

.tok-info svg { color: var(--m3d-accent-text); }
.tok-info p { margin: 0; }

.tok-count {
  justify-self: end;
  white-space: nowrap;
  font-family: var(--m3d-font-mono);
}

@media (max-width: 600px) {
  .a-card.tok-info { grid-template-columns: auto minmax(0, 1fr); }
  .tok-count { grid-column: 2; }
}

.tok-info b { color: var(--m3d-text); }
.tok-table-wrap { overflow-x: auto; }
.tok-input--short { max-width: 120px; }

/* A token just made or rotated: the soft accent the secret block uses, for a few seconds. */
.tok-row--new td { background: var(--m3d-accent-soft); }
/* On that accent the quiet colours fall under 4.5 to 1. */
.tok-row--new :is(small, .tok-scope:not(.tok-scope--all)) { color: var(--m3d-text); }
.tok-act .a-btn--danger { color: color-mix(in srgb, var(--m3d-danger) 55%, var(--m3d-text)); }

/* Phone: each token is a card (E04 6.7′): name on top, then label and value lines, actions last. */
@media (max-width: 1039px) {
  .tok-table colgroup { display: none; }
  .tok-table, .tok-table tbody, .tok-table tr, .tok-table td { display: block; }
  .tok-table thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }

  .tok-table tbody tr {
    margin-bottom: 12px;
    padding: 12px;
    border: 1px solid var(--m3d-border);
    border-radius: var(--m3d-radius-md);
  }

  .tok-table tbody td { padding: 4px 0; border-bottom: 0; }

  .tok-table tbody td[data-label]::before {
    content: attr(data-label);
    display: block;
    color: var(--m3d-text-muted);
    font: 500 12px / 1.4 var(--m3d-font-sans);
  }

  .tok-table tbody .tok-act { display: flex; gap: 8px; justify-content: flex-start; padding-top: 8px; }
}

.tok-form, .tok-fresh {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 20px;
  padding: 5px;
  overflow-wrap: anywhere;
}

.tok-intro, .tok-confirm {
  margin: 0;
  color: var(--m3d-text-muted);
  font: 400 14px / 1.5 var(--m3d-font-sans);
}

.tok-confirm {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--m3d-radius-sm);
  color: var(--m3d-accent-text);
  background: var(--m3d-accent-soft);
  font-size: 13px;
}

.tok-form .tok-label { padding: 0 0 6px; font-size: 14px; }
.tok-form .tok-input { min-width: 0; min-height: 44px; box-sizing: border-box; }
.tok-form .a-seg { border-radius: var(--m3d-radius-md); padding: 4px; }
.tok-form .tok-fieldset { border-top: 1px solid var(--m3d-border); padding-top: 16px; }
.tok-form legend { float: left; width: 100%; }

.tok-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; border: 0; padding: 0; margin: 0; }
.tok-label { font: 600 13px var(--m3d-font-sans); }
.tok-note { color: var(--m3d-text-muted); font-size: 13px; }
.tok-error { margin: 0; color: var(--m3d-danger); font-size: 13px; }
.tok-warn { margin: 0; color: var(--m3d-warning); font-size: 13px; }

.tok-input {
  padding: 10px 12px;
  border: 1px solid var(--m3d-border-strong);
  border-radius: var(--m3d-radius-sm);
  background: var(--m3d-surface);
  color: var(--m3d-text);
  font: inherit;
}

.tok-input:focus-visible { outline: 3px solid var(--m3d-focus-ring); outline-offset: 2px; }
.tok-fieldset { gap: 8px; }
.tok-apps {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(146px, 1fr));
  gap: 8px;
}

.tok-app {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 46px;
  border: 1px solid var(--m3d-border);
  border-radius: var(--m3d-radius-sm);
  padding: 0 10px;
  background: var(--m3d-surface-2);
  font: 500 12.5px / 1.2 var(--m3d-font-sans);
}

.tok-app span { flex: 1; }
.tok-app:hover { border-color: var(--m3d-text-muted); }
.tok-app input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  cursor: pointer;
  opacity: 0;
}

.tok-app:focus-within { outline: 3px solid var(--m3d-focus-ring); }

.tok-app--on {
  color: var(--m3d-accent-text);
  border-color: currentColor;
  background: var(--m3d-accent-soft);
}

.tok-permissions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.tok-from {
  display: inline-block;
  border-radius: var(--m3d-radius-pill);
  padding: 0 6px;
  font: 500 11px / 17px var(--m3d-font-sans);
  background: var(--m3d-accent-soft);
  color: var(--m3d-accent-text);
}

.tok-group { display: flex; flex-direction: column; gap: 6px; }
.tok-permissions .tok-group {
  gap: 2px;
  padding: 6px;
  border: 1px solid var(--m3d-border);
  border-radius: var(--m3d-radius-md);
}

.tok-group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  font-size: 14px;
}
.tok-selected { color: var(--m3d-text-muted); font: 500 12px / 1.4 var(--m3d-font-mono); }
.tok-permissions .tok-check {
  align-items: flex-start;
  min-height: 44px;
  padding: 9px 8px;
  border-radius: var(--m3d-radius-sm);
  font-weight: 600;
  cursor: pointer;
}
.tok-permissions .tok-check:hover,
.tok-permissions .tok-check:has(:checked) { background: var(--m3d-surface-2); }
.tok-permissions .tok-check input { width: 16px; height: 16px; margin: 0; }
.tok-permissions .tok-check em { display: block; margin: 3px 0; font-weight: 400; }

.tok-group .tok-check { font-size: 12.5px; line-height: 1.35; }
.tok-check input { flex: none; accent-color: var(--m3d-accent); }

@media (max-width: 520px) {
  .tok-permissions { grid-template-columns: minmax(0, 1fr); }
}
.tok-check { display: flex; align-items: center; gap: 8px; font-size: 14px; }
.tok-check em { color: var(--m3d-text-muted); font-style: normal; }
.tok-grace { gap: 10px; }
.tok-grace legend { padding: 0 0 8px; color: var(--m3d-text); }
.tok-grace summary { color: var(--m3d-accent-text); cursor: pointer; }
.tok-grace .tok-input { margin: 8px 0 0 8px; }
.tok-radio {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px;
  cursor: pointer;
  border-radius: var(--m3d-radius-md);
  border: 1px solid var(--m3d-border);
}

.tok-radio--on {
  background: var(--m3d-accent-soft);
  border-color: var(--m3d-accent);
}

.tok-radio input { accent-color: var(--m3d-accent); }
.tok-radio b { display: block; color: var(--m3d-text); }

.tok-summary { margin: 0; padding: 10px 12px; border-radius: var(--m3d-radius-sm); background: var(--m3d-surface-2); font-size: 13px; }

/* The secret: a read-only block, not a text box, so nothing keeps it for autofill or form history. */
.tok-secret {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 8px 8px 8px 14px;
  border-radius: var(--m3d-radius-md);
  background: var(--m3d-accent-soft);
  box-shadow: inset 0 0 0 1px var(--m3d-accent);
}

.tok-secret__text {
  flex: 1;
  min-width: 0;
  color: var(--m3d-text);
  font: 13.5px / 20px var(--m3d-font-mono);
  word-break: break-all;
  user-select: all;
}

.tok-dl { display: grid; grid-template-columns: 120px auto; gap: 6px 12px; margin: 0; font-size: 13px; }
.tok-dl dt { color: var(--m3d-text-muted); }
.tok-dl dd { margin: 0; }

.tok-pre {
  margin: 0;
  padding: 12px 14px;
  overflow-x: auto;
  border-radius: var(--m3d-radius-md);
  background: var(--m3d-surface-2);
  font: 12.5px var(--m3d-font-mono);
}

.tok-listed { flex: 1; color: var(--m3d-text-muted); font-size: 13px; }
.tok-guard { display: flex; flex: 1; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: flex-end; }
.tok-guard__text { flex: 1 1 220px; font-size: 14px; }
.a-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
