<template>
  <div class="prs-wrap">
    <div class="prs-hdr">
      <div class="prs-heading">
        <h1 class="prs-title">
          Printers <span
            v-if="ready"
            class="prs-count"
          >{{ rows.length }}</span>
        </h1>
        <a
          class="prs-missing"
          :href="missingPrinterUrl"
          data-tid="missing-printer"
        >Don't see your printer?</a>
      </div>
      <ASegmented
        :value="viewMode"
        :options="viewOptions"
        label="Printers view"
        data-tid="printers-view-toggle"
        @input="setViewMode"
      />
      <AButton
        variant="primary"
        icon="plus"
        size="sm"
        :href="findPrinterUrl"
        data-tid="account-find-printer"
      >
        Add a printer
      </AButton>
    </div>

    <AccountInvites />

    <p
      v-if="!ready"
      role="status"
      class="prs-span-12"
    >
      Loading printers…
    </p>
    <ACard
      v-else-if="!rows.length"
      class="prs-span-12"
      data-tid="printers-empty"
    >
      <AEmpty
        title="No printers on your account yet"
        line="Add one in Control: it finds printers on your network and over Bluetooth."
      >
        <AButton
          :href="controlUrl + '/'"
          external
          size="sm"
        >
          Open Control
        </AButton>
      </AEmpty>
    </ACard>

    <!-- 6.1″ List view -->
    <ACard
      v-else-if="viewMode === 'list'"
      class="prs-span-12"
      data-tid="printers-list-view"
    >
      <div class="prs-tools">
        <div class="prs-search">
          <AIcon
            name="search"
            :size="15"
            class="prs-search__ic"
          />
          <input
            v-model="query"
            type="search"
            class="prs-search__in"
            placeholder="Search printers and jobs"
            aria-label="Search printers and jobs"
            data-tid="printers-search"
          >
        </div>

        <ASegmented
          :value="stateFilter"
          :options="stateOptions"
          label="Filter by state"
          data-tid="printers-state-filter"
          @input="stateFilter = $event"
        />

        <label class="prs-chip prs-connection">
          Connection <em>{{ connectionLabel }}</em>
          <AIcon
            name="chevron-down"
            :size="14"
          />
          <select
            v-model="connection"
            aria-label="Filter by connection"
            data-tid="printers-connection"
          >
            <option
              v-for="opt in connections"
              :key="opt.value"
              :value="opt.value"
            >{{ opt.label }}</option>
          </select>
        </label>

        <AMenu
          class="prs-sort"
          label="Sort printers"
          :width="180"
        >
          <template #trigger>
            <button
              type="button"
              class="prs-chip"
              data-tid="printers-sort"
            >
              <span>Sort <em>{{ sortLabel }}</em></span>
              <AIcon
                name="chevron-down"
                :size="14"
              />
            </button>
          </template>
          <template #default="{ close }">
            <button
              v-for="opt in sortOptions"
              :key="opt.value"
              type="button"
              class="prs-opt"
              @click="sortBy = opt.value; close()"
            >
              {{ opt.label }}
            </button>
          </template>
        </AMenu>
      </div>

      <AEmpty
        v-if="!filteredRows.length"
        title="No printers match"
        line="Try another search or filter."
      >
        <AButton
          size="sm"
          @click="clearFilters"
        >
          Clear filters
        </AButton>
      </AEmpty>

      <template v-else>
        <div
          class="pl-head"
          aria-hidden="true"
        >
          <span />
          <span>Printer</span>
          <span>State</span>
          <span>Job</span>
          <span>Connection</span>
          <span>Shared with</span>
          <span class="pl-right">Last used</span>
          <span />
        </div>

        <div class="pl-list">
          <div
            v-for="row in filteredRows"
            :key="row.id"
            class="pl-row"
            :class="{ 'pl-row--off': !row.online }"
            data-tid="printers-list-row"
          >
            <a
              :href="row.controlHref"
              class="pl-link"
              data-tid="printer-row-link"
            >
              <span
                class="pl-thumb"
                aria-hidden="true"
              >
                <img
                  :src="m1Light"
                  alt=""
                  width="44"
                  height="44"
                  class="pl-thumb__img pl-thumb__img--light"
                >
                <img
                  :src="m1Dark"
                  alt=""
                  width="44"
                  height="44"
                  class="pl-thumb__img pl-thumb__img--dark"
                >
              </span>
              <span class="pl-name-col">
                <span
                  class="pl-name"
                  :title="row.name"
                >{{ row.name }}</span>
                <span class="pl-sub">{{ row.sinceText }}</span>
              </span>
              <PrinterState
                v-if="row.hasJobState"
                :row="row"
                class="pl-status"
              />
              <span
                v-else
                class="pl-status pl-sub"
              >Status in Control</span>
              <span class="pl-job">
                <span
                  class="pl-sub"
                  :title="row.subLine"
                >{{ row.subLine }}</span>
                <span
                  v-if="row.percent !== null"
                  class="pl-progress"
                  :class="{ 'pl-progress--paused': row.pill === 'paused' }"
                  role="progressbar"
                  :aria-label="`Print progress on ${row.name}`"
                  :aria-valuenow="row.percent"
                ><span :style="{ width: row.percent + '%' }" /></span>
              </span>
              <span
                class="pl-conn"
                :title="row.hasConnection ? row.connTitle : ''"
              >
                <template v-if="row.hasConnection">
                  <AIcon
                    :name="row.connIcon"
                    :size="15"
                  />
                  <span>{{ row.connLabel }}</span>
                </template>
                <span v-else>—</span>
              </span>
              <span class="pl-sub pl-shared">{{ row.sharedWithText }}</span>
              <span class="pl-lu">{{ row.lastUsedText }}</span>
            </a>
            <AMenu
              :label="`More for ${row.name}`"
              :width="200"
            >
              <template #trigger>
                <button
                  type="button"
                  class="pl-dots"
                  :aria-label="`More for ${row.name}`"
                >
                  <AIcon
                    name="more-horizontal"
                    :size="18"
                  />
                </button>
              </template>
              <template #default="{ close }">
                <button
                  v-if="!row.shared"
                  type="button"
                  class="prs-opt"
                  @click="openSharing(row); close()"
                >
                  Manage sharing
                </button>
                <a
                  :href="row.controlHref"
                  class="prs-opt"
                  @click="close"
                >Open in Control</a>
                <button
                  type="button"
                  class="prs-opt prs-opt--danger"
                  @click="removeTarget = row; close()"
                >
                  {{ row.shared ? 'Leave this printer' : 'Remove from account' }}
                </button>
              </template>
            </AMenu>
          </div>
        </div>

        <div class="pl-foot">
          <span>{{ listSummary }}</span>
          <span class="pl-foot__mono">1–{{ filteredRows.length }} of {{ rows.length }}</span>
        </div>
      </template>
    </ACard>

    <!-- 6.5 Cards view -->
    <template v-else>
      <ACard
        v-for="row in rows"
        :key="row.id"
        flush
        class="prs-card"
        data-tid="printer-card"
      >
        <div
          class="pc-well"
          :class="{ 'pc-well--off': !row.online }"
        >
          <img
            :src="m1Light"
            alt=""
            class="pc-img pc-img--light"
          >
          <img
            :src="m1Dark"
            alt=""
            class="pc-img pc-img--dark"
          >
          <div
            v-if="row.percent !== null"
            class="pc-progress"
            :class="{ 'pc-progress--paused': row.pill === 'paused' }"
            role="progressbar"
            aria-orientation="vertical"
            :aria-label="`Print progress on ${row.name}`"
            :aria-valuenow="row.percent"
          >
            <i
              v-for="mark in 4"
              :key="mark"
              :style="{ top: mark * 25 + '%' }"
            />
            <span
              class="pc-progress__line"
              :style="{ height: row.percent + '%' }"
            ><b>{{ row.percent }}%</b></span>
          </div>
        </div>
        <div class="pc-body">
          <div class="pc-top">
            <b :title="row.name">{{ row.name }}</b>
            <PrinterState
              v-if="row.hasJobState"
              card
              :row="row"
            />
            <span
              v-else
              class="pl-sub"
            >Status in Control</span>
          </div>
          <p class="pc-tenure">
            {{ row.shared ? `${row.sinceText} · ${row.role === 'viewer' ? 'can watch' : 'can print'}` : `${row.sinceText} · shared with ${row.sharedWithText}` }}
          </p>
        </div>
        <div class="pc-acts">
          <AButton
            v-if="!row.shared"
            size="sm"
            data-tid="printer-manage-sharing"
            @click="openSharing(row)"
          >
            Manage sharing
          </AButton>
          <AButton
            size="sm"
            :href="row.controlHref"
            external
          >
            Open in Control
          </AButton>
          <AButton
            variant="danger"
            size="sm"
            write
            class="pc-remove"
            @click="removeTarget = row"
          >
            {{ row.shared ? 'Leave' : 'Remove' }}
          </AButton>
        </div>
      </ACard>
    </template>

    <!-- Sharing sheet -->
    <ASheet
      :open="Boolean(sharingPrinter)"
      eyebrow="Sharing"
      :title="`Share ${sharingPrinter?.name || ''}`"
      @close="sharingPrinter = null"
    >
      <p
        v-if="!shares.length && !invites.length"
        class="sh-muted"
      >
        Nobody else can use this printer.
      </p>
      <div
        v-else
        class="sh-list"
      >
        <div
          v-for="s in shares"
          :key="s.id"
          class="sh-row"
        >
          <div class="sh-info">
            <b>{{ s.name || s.email }}</b>
            <span>{{ s.role === 'viewer' ? 'Can watch' : 'Can print' }}</span>
          </div>
          <AButton
            variant="ghost"
            size="sm"
            write
            :aria-label="`Stop sharing with ${s.name || s.email}`"
            @click="stopShare(s.id, s.name || s.email)"
          >
            Remove
          </AButton>
        </div>
        <div
          v-for="inv in invites"
          :key="inv.id"
          class="sh-row"
        >
          <div class="sh-info">
            <b>{{ inv.email }}</b>
            <span>{{ inv.role === 'viewer' ? 'Can watch' : 'Can print' }} · invited, waiting</span>
          </div>
          <AButton
            variant="ghost"
            size="sm"
            write
            :aria-label="`Cancel invite for ${inv.email}`"
            @click="cancelInvite(inv.id, inv.email)"
          >
            Cancel
          </AButton>
        </div>
      </div>

      <form
        class="sh-form"
        @submit.prevent="sendInvite"
      >
        <AuthField
          id="acct-share-email"
          v-model="inviteEmail"
          label="Email"
          type="email"
          autocomplete="email"
          :error="inviteError"
        />
        <ASegmented
          :value="inviteRole"
          :options="roleOptions"
          label="Role"
          @input="inviteRole = $event"
        />
        <AButton
          variant="primary"
          type="submit"
          write
          :loading="inviting"
        >
          Share
        </AButton>
      </form>
    </ASheet>

    <!-- Remove / Leave dialog -->
    <ADialog
      :open="Boolean(removeTarget)"
      danger
      :eyebrow="removeTarget?.shared ? 'Leave printer' : 'Remove printer'"
      :title="removeTarget?.shared ? `Leave ${removeTarget.name}?` : `Remove ${removeTarget?.name || ''} from your account?`"
      @close="removeTarget = null"
    >
      <p class="sh-muted">
        {{ removeTarget?.shared
          ? `You stop seeing it. ${removeTarget.sharedBy} can share it with you again.`
          : 'Sharing ends and its activity leaves your spool. The printer keeps working, and you or the next owner can add it again at the printer.' }}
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
          :loading="removing"
          @click="confirmRemove"
        >
          {{ removeTarget?.shared ? 'Leave' : 'Remove' }}
        </AButton>
      </template>
    </ADialog>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router/composables'
import m1Light from '@/assets/m1/m1-card-empty-light.webp'
import m1Dark from '@/assets/m1/m1-card-empty-dark.webp'
import AuthField from '../../components/AuthField.vue'
import { CONTROL_URL, FIND_PRINTER_URL, MISSING_PRINTER_URL } from '../../services/links'
import { accountsApi, ApiProblem, type AccountPrinterInvite, type AccountPrinterShare } from '../../services/account-api'
import { formatPrinterRow, sortPrinterRows, type PrinterDisplayRow } from '../../services/account-models'
import AButton from '../../ui/AButton.vue'
import ACard from '../../ui/ACard.vue'
import ADialog from '../../ui/ADialog.vue'
import AEmpty from '../../ui/AEmpty.vue'
import AIcon from '../../ui/AIcon.vue'
import AMenu from '../../ui/AMenu.vue'
import ASegmented from '../../ui/ASegmented.vue'
import ASheet from '../../ui/ASheet.vue'
import PrinterState from './PrinterState.vue'
import { showToast } from '../../ui/toast'
import { useAccountPage } from './page-state'

export default defineComponent({
  name: 'AccountPrintersPage',
  components: { AccountInvites: () => import('./AccountInvites.vue'), AButton, ACard, ADialog, AEmpty, AIcon, AMenu, ASegmented, ASheet, PrinterState, AuthField },
  setup () {
    const page = useAccountPage()
    const route = useRoute()
    const router = useRouter()

    const query = ref('')
    const stateFilter = ref('all')
    const connection = ref('any')
    const connections = [
      { value: 'any', label: 'any' },
      { value: 'lan', label: 'Wi-Fi' },
      { value: 'cloud', label: 'Cloud' },
      { value: 'ble', label: 'Bluetooth' },
      { value: 'shared', label: 'Shared with you' },
      { value: 'offline', label: 'Offline' }
    ]
    const connectionLabel = computed(() => connections.find(o => o.value === connection.value)?.label)
    const sortBy = ref<'last_used' | 'name' | 'state' | 'since'>('last_used')

    const sharingPrinter = ref<PrinterDisplayRow | null>(null)
    const shares = ref<AccountPrinterShare[]>([])
    const invites = ref<AccountPrinterInvite[]>([])
    const inviteEmail = ref('')
    const inviteRole = ref('operator')
    const inviteError = ref('')
    const inviting = ref(false)

    const removeTarget = ref<PrinterDisplayRow | null>(null)
    const removing = ref(false)

    const ready = computed(() => page.printersLoaded.value)
    // Keep the reference time of a list response stable across sorting and filtering.
    const reportedRows = computed(() => page.printers.value.map(printer => {
      const row = formatPrinterRow(printer)
      if (!row.hasJobState) {
        row.pill = 'unknown'
        row.subLine = row.shareLine
      }
      return row
    }))
    const rows = computed(() => sortPrinterRows(reportedRows.value, sortBy.value))

    function resolveInitialView (): 'list' | 'cards' {
      const qv = route.query.view
      if (qv === 'list' || qv === 'cards') return qv
      try {
        const stored = window.localStorage.getItem('muon3d.account.printers.view')
        if (stored === 'list' || stored === 'cards') return stored
      } catch {
        // Ignore storage errors.
      }
      return page.printers.value.length > 6 ? 'list' : 'cards'
    }

    const viewMode = ref<'list' | 'cards'>(resolveInitialView())
    watch(ready, loaded => {
      if (loaded) viewMode.value = resolveInitialView()
    })
    watch(() => route.query.view, qv => {
      if (qv === 'list' || qv === 'cards') viewMode.value = qv
    })

    function setViewMode (mode: string) {
      if (mode !== 'list' && mode !== 'cards') return
      viewMode.value = mode
      try {
        window.localStorage.setItem('muon3d.account.printers.view', mode)
      } catch {
        // Ignore storage errors.
      }
      router.replace({ query: { ...route.query, view: mode } }).catch(() => {})
    }

    const viewOptions = [
      { value: 'list', label: 'List', icon: 'list' },
      { value: 'cards', label: 'Cards', icon: 'layout-grid' }
    ]

    const sortOptions: Array<{ value: 'last_used' | 'name' | 'state' | 'since', label: string }> = [
      { value: 'last_used', label: 'last used' },
      { value: 'name', label: 'name' },
      { value: 'state', label: 'state' },
      { value: 'since', label: 'yours since' }
    ]

    const sortLabel = computed(() => sortOptions.find(o => o.value === sortBy.value)?.label ?? 'last used')

    const matches = computed(() => {
      const needle = query.value.trim().toLowerCase()
      return rows.value.filter(r => {
        if (connection.value !== 'any' && (!r.hasConnection || r.connKind !== connection.value)) return false
        return !needle || r.name.toLowerCase().includes(needle) || r.subLine.toLowerCase().includes(needle)
      })
    })

    const stateOptions = computed(() => [
      { value: 'all', label: 'All', count: matches.value.length },
      ...[
        { value: 'printing', label: 'Printing' },
        { value: 'paused', label: 'Paused' },
        { value: 'idle', label: 'Idle' },
        { value: 'offline', label: 'Offline' },
        { value: 'error', label: 'Needs attention' },
        { value: 'unknown', label: 'In Control' }
      ].filter(o => !['error', 'unknown'].includes(o.value) || rows.value.some(r => r.pill === o.value))
        .map(o => ({ ...o, count: matches.value.filter(r => r.pill === o.value).length }))
    ])

    const filteredRows = computed(() => stateFilter.value === 'all'
      ? matches.value
      : matches.value.filter(row => row.pill === stateFilter.value))

    const listSummary = computed(() => {
      const yours = rows.value.filter(r => !r.shared).length
      const shared = rows.value.length - yours
      return `${rows.value.length} ${rows.value.length === 1 ? 'printer' : 'printers'} · ${yours} yours, ${shared} shared with you`
    })

    const roleOptions = [
      { value: 'operator', label: 'Can print' },
      { value: 'viewer', label: 'Can watch' }
    ]

    function clearFilters () {
      query.value = ''
      stateFilter.value = 'all'
      connection.value = 'any'
    }

    async function openSharing (row: PrinterDisplayRow) {
      sharingPrinter.value = row
      inviteEmail.value = ''
      inviteError.value = ''
      shares.value = []
      invites.value = []
      const [s, inv] = await Promise.all([
        accountsApi.shares(row.id).catch(() => []),
        accountsApi.invites(row.id).catch(() => [])
      ])
      shares.value = s
      invites.value = inv
    }

    async function sendInvite () {
      const printer = sharingPrinter.value
      if (!printer) return
      const email = inviteEmail.value.trim()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        inviteError.value = 'Enter an email address like name@example.com.'
        return
      }
      if (email.toLowerCase() === (page.me.value?.account.email || '').toLowerCase()) {
        inviteError.value = "That's your own address."
        return
      }
      inviting.value = true
      inviteError.value = ''
      try {
        const res = await accountsApi.sendInvite(printer.id, email, inviteRole.value)
        invites.value = [...invites.value, res.invite]
        inviteEmail.value = ''
        showToast({ kind: 'success', text: `Invited ${email}.` })
        await page.refreshPrinters()
      } catch (err) {
        inviteError.value = err instanceof ApiProblem ? (err.detail || err.title) : "Couldn't send invite."
      } finally {
        inviting.value = false
      }
    }

    async function stopShare (shareId: string, who: string) {
      const printer = sharingPrinter.value
      if (!printer) return
      try {
        await accountsApi.removeShare(printer.id, shareId)
        shares.value = shares.value.filter(s => s.id !== shareId)
        showToast({ kind: 'success', text: `Stopped sharing with ${who}.` })
        await page.refreshPrinters()
      } catch (err) {
        showToast({ kind: 'error', text: err instanceof ApiProblem ? err.title : "Couldn't stop sharing." })
      }
    }

    async function cancelInvite (inviteId: string, email: string) {
      const printer = sharingPrinter.value
      if (!printer) return
      try {
        await accountsApi.withdrawInvite(printer.id, inviteId)
        invites.value = invites.value.filter(i => i.id !== inviteId)
        showToast({ kind: 'success', text: `Stopped sharing with ${email}.` })
        await page.refreshPrinters()
      } catch (err) {
        showToast({ kind: 'error', text: err instanceof ApiProblem ? err.title : "Couldn't cancel invite." })
      }
    }

    async function confirmRemove () {
      const target = removeTarget.value
      if (!target) return
      removing.value = true
      try {
        if (target.shared && target.shareId) {
          await accountsApi.removeShare(target.id, target.shareId)
        } else {
          await accountsApi.removePrinter(target.id)
        }
        removeTarget.value = null
        showToast({ kind: 'success', text: `${target.name} removed from your account.` })
        await page.refreshPrinters()
      } catch (err) {
        showToast({ kind: 'error', text: err instanceof ApiProblem ? err.title : "Couldn't remove printer." })
      } finally {
        removing.value = false
      }
    }

    return {
      m1Light,
      m1Dark,
      controlUrl: CONTROL_URL,
      findPrinterUrl: FIND_PRINTER_URL,
      missingPrinterUrl: MISSING_PRINTER_URL,
      ready,
      rows,
      filteredRows,
      connection,
      connectionLabel,
      connections,
      viewMode,
      viewOptions,
      query,
      stateFilter,
      stateOptions,
      sortBy,
      sortOptions,
      sortLabel,
      listSummary,
      sharingPrinter,
      shares,
      invites,
      inviteEmail,
      inviteRole,
      inviteError,
      inviting,
      roleOptions,
      removeTarget,
      removing,
      setViewMode,
      clearFilters,
      openSharing,
      sendInvite,
      stopShare,
      cancelInvite,
      confirmRemove
    }
  }
})
</script>

<style scoped>
.prs-wrap {
  display: contents;
}

.prs-hdr {
  grid-column: span 12;
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 16px;
}

.prs-heading {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.prs-title {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  font: 600 20px / 26px var(--m3d-font-sans);
}

.prs-missing {
  align-self: flex-start;
  font-size: 13px;
  color: var(--m3d-accent-text);
  text-underline-offset: 3px;
}

.prs-count {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-fill);
  font: 600 13px / 1 var(--m3d-font-mono);
}

.prs-span-12 {
  grid-column: span 12;
}

.prs-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.prs-search {
  position: relative;
  display: flex;
  align-items: center;
  width: 210px;
}

.prs-search__ic {
  position: absolute;
  left: 12px;
  color: var(--m3d-text-muted);
  pointer-events: none;
}

.prs-search__in {
  box-sizing: border-box;
  width: 100%;
  height: 36px;
  padding: 0 12px 0 34px;
  border: 0;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-fill);
  color: var(--m3d-text);
  font: 400 14px / 1 var(--m3d-font-sans);
}

.prs-search__in:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3px var(--m3d-focus-ring);
}

.prs-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-fill);
  color: var(--m3d-text);
  font: 500 13px / 1 var(--m3d-font-sans);
  cursor: pointer;
}

.prs-chip em {
  color: var(--m3d-text-muted);
  font-style: normal;
}

.prs-connection {
  position: relative;
}

.prs-connection select {
  position: absolute;
  inset: 0;
  width: 100%;
  cursor: pointer;
  opacity: 0;
}

.prs-connection:focus-within {
  box-shadow: 0 0 0 3px var(--m3d-focus-ring);
}

.prs-sort {
  margin-left: auto;
}

.prs-opt {
  display: block;
  width: 100%;
  padding: 8px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--m3d-text);
  font-size: 13px;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
  box-sizing: border-box;
}

.prs-opt:hover {
  background: var(--m3d-hover);
}

.prs-opt--danger {
  color: var(--m3d-danger);
}

.prs-span-12 {
  --list-columns: 44px minmax(0, 1.15fr) 120px minmax(0, 1.2fr) 156px 104px 84px;
}

.pl-head,
.pl-row,
.pl-link {
  display: grid;
  gap: 12px;
  align-items: center;
}

.pl-head {
  grid-template-columns: var(--list-columns) 32px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--m3d-border);
  color: var(--m3d-text-muted);
  font: 500 12px / 1 var(--m3d-font-sans);
}

.pl-right {
  text-align: right;
}

.pl-row {
  grid-template-columns: minmax(0, 1fr) 32px;
  border-top: 1px solid var(--m3d-border);
}

.pl-link {
  grid-template-columns: var(--list-columns);
  box-sizing: border-box;
  min-height: 60px;
  padding: 8px 0;
  color: inherit;
  text-decoration: none;
  border-radius: var(--m3d-radius-sm);
}

.pl-link:hover {
  background: var(--m3d-hover);
}

.pl-link:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3px var(--m3d-focus-ring);
}

.pl-row:first-child {
  border-top: 0;
}

.pl-thumb {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  overflow: hidden;
  background: var(--m3d-surface-2);
  box-shadow: inset 0 0 0 1px var(--m3d-border);
}

.pl-thumb__img {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: 3px;
  object-fit: contain;
}

.pl-row--off .pl-thumb__img {
  opacity: 0.38;
}

.pl-thumb__img--light,
.pc-img--light {
  display: none;
}

.pl-name-col {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.pl-name {
  color: var(--m3d-text);
  font: 600 14px / 1.3 var(--m3d-font-sans);
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pl-name:hover {
  text-decoration: underline;
}

.pl-sub {
  color: var(--m3d-text-muted);
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pl-job {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.pl-progress {
  overflow: hidden;
  height: 4px;
  border-radius: 2px;
  background: var(--m3d-border);
  max-width: 180px;
}

.pl-progress span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--m3d-accent);
}

.pl-progress--paused span {
  background: var(--m3d-warning);
}

.pl-conn svg {
  color: var(--m3d-accent-text);
  flex: none;
}

.pl-conn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.pl-lu {
  color: var(--m3d-text-muted);
  font: 400 11.5px / 16px var(--m3d-font-mono);
  text-align: right;
}

.pl-dots {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--m3d-text-muted);
  cursor: pointer;
}

.pl-dots:hover {
  background: var(--m3d-hover);
}

.pl-foot {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  justify-content: space-between;
  padding-top: 12px;
  border-top: 1px solid var(--m3d-border);
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.pl-foot__mono {
  font: 500 12px / 1 var(--m3d-font-mono);
}

.prs-card {
  position: relative;
  grid-column: span 4;
}

.pc-well {
  position: relative;
  box-sizing: border-box;
  width: 100%;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  aspect-ratio: 5 / 4;
  max-height: 200px;
  background: var(--m3d-surface-2);
  display: grid;
  place-items: center;
  padding: 12px;
}

.pc-well--off .pc-img {
  opacity: 0.35;
}

.pc-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.pc-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px 16px 12px;
}

.pc-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pc-top b {
  font-size: 15px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pc-tenure {
  margin: 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.pc-acts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 0 16px 14px;
}

/* The scale hangs from the plate at the top of the picture. */
.pc-progress {
  position: absolute;
  inset: 0 auto 34px 21px;
  width: 2px;
  color: var(--m3d-accent-text);
}

.pc-progress--paused { color: var(--m3d-warning); }

.pc-progress::before {
  content: "";
  position: absolute;
  inset: 1px 0 -22px;
  border-left: 1px dotted var(--m3d-border);
}

.pc-progress i {
  position: absolute;
  right: 100%;
  width: 5px;
  height: 1px;
  background: var(--m3d-border);
}

.pc-progress__line {
  display: block;
  position: relative;
  background: currentColor;
}

.pc-progress__line::after {
  content: "";
  position: absolute;
  left: -3px;
  bottom: -4px;
  width: 8px;
  height: 8px;
  box-sizing: border-box;
  border-radius: 50%;
  border: 2px solid;
  background: var(--m3d-surface-2);
}

.pc-progress__line b {
  position: absolute;
  left: 50%;
  top: calc(100% + 8px);
  transform: translateX(-50%);
  font: 500 11px / 16px var(--m3d-font-mono);
  background: var(--m3d-surface-2);
}

.sh-muted {
  margin: 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.sh-list {
  display: flex;
  flex-direction: column;
}

.sh-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 52px;
  padding: 8px 0;
  border-top: 1px solid var(--m3d-border);
}

.sh-row:first-child {
  border-top: 0;
}

.sh-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.sh-info b {
  font-size: 14px;
  overflow-wrap: anywhere;
}

.sh-info span {
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.sh-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 14px;
  border-top: 1px solid var(--m3d-border);
}

@media (max-width: 1320px) {
  .prs-span-12 {
    --list-columns: 44px minmax(0, 1.15fr) 112px minmax(0, 1.2fr) 128px 90px 76px;
  }
}

@media (max-width: 1239px) {
  .prs-card {
    grid-column: span 6;
  }
}

@media (max-width: 1099px) {
  .prs-hdr,
  .prs-span-12,
  .prs-card {
    grid-column: 1 / -1;
  }

  .pl-head {
    display: none;
  }

  .pl-row {
    gap: 8px;
  }

  .pl-link {
    grid-template-columns: 40px minmax(0, 1fr) auto;
    gap: 5px 8px;
    padding: 12px 0;
  }

  .pl-thumb {
    width: 40px;
    height: 40px;
    grid-row: 1 / 3;
  }

  .pl-status {
    justify-self: end;
  }

  .pl-job {
    grid-column: 2 / 4;
  }

  .pl-conn,
  .pl-shared {
    grid-column: 2;
  }

  .pl-lu {
    grid-column: 3;
    grid-row: 3;
  }
}

@media (max-width: 680px) {
  .prs-heading, .prs-search {
    flex-basis: 100%;
  }

  .prs-hdr {
    justify-content: space-between;
    gap: 10px;
  }
}
</style>

<style>
html[data-theme='light'] .pl-thumb__img--light,
html[data-theme='light'] .pc-img--light {
  display: block;
}

html[data-theme='light'] .pl-thumb__img--dark,
html[data-theme='light'] .pc-img--dark {
  display: none;
}
</style>
