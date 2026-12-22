<template>
  <div class="prv-wrap">
    <h1 class="a-sr">
      Privacy &amp; data
    </h1>

    <ACard
      title="Crash and failure reports"
      class="prv-span-6"
      data-tid="privacy-reports-card"
    >
      <template #end>
        <ASwitch
          :value="autoReportsValue"
          label="Crash and failure reports"
          write
          :disabled="!autoReportsSupported"
          :pending="savingKey === 'auto_reports'"
          data-tid="privacy-auto-reports"
          @input="togglePref('auto_reports', $event)"
        />
      </template>
      <p class="prv-copy">
        Automatic minimal events: what failed, the version and the printer model. No files, no names. Turn off any time.
        <span
          v-if="!autoReportsSupported"
          class="prv-soon"
        > (Coming soon on this server.)</span>
      </p>
    </ACard>

    <p
      v-if="loadError"
      class="prv-copy prv-span-12"
      role="alert"
      data-tid="privacy-load-error"
    >
      We couldn't load this page. Sign in again to continue.
    </p>

    <ACard
      title="Product updates by email"
      class="prv-span-6"
      data-tid="privacy-email-card"
    >
      <template #end>
        <ASwitch
          :value="Boolean(prefs?.email_news)"
          label="Product updates by email"
          write
          :disabled="!prefs"
          :pending="savingKey === 'email_news'"
          data-tid="privacy-email-news"
          @input="togglePref('email_news', $event)"
        />
      </template>
      <p class="prv-copy">
        A short note when something new ships. Never more than twice a month.
      </p>
    </ACard>

    <ACard
      class="prv-span-12"
      data-tid="privacy-download-card"
    >
      <div class="prv-row">
        <div class="prv-row__text">
          <h2 class="prv-h2">
            Download your data
          </h2>
          <p class="prv-copy">
            Your profile, sign-in history, printers and Library metadata as a ZIP. Ready within 24 hours.
          </p>
          <p
            v-if="exportNote"
            class="prv-status"
            data-tid="privacy-export-status"
          >
            {{ exportNote }}
          </p>
        </div>
        <AButton
          v-if="canDownload"
          size="sm"
          write
          :loading="downloading"
          :disabled="loadingExports || requestingExport"
          data-tid="privacy-download"
          @click="download"
        >
          Download ZIP
        </AButton>
        <AButton
          size="sm"
          write
          :loading="requestingExport"
          :disabled="loadingExports || exportPending || downloading"
          data-tid="privacy-request-download"
          @click="requestDownload"
        >
          {{ canDownload ? 'Request another copy' : 'Request download' }}
        </AButton>
      </div>
    </ACard>

    <ACard
      id="delete"
      tone="danger"
      class="prv-span-12"
      data-tid="privacy-delete-card"
    >
      <div class="prv-row">
        <div class="prv-row__text">
          <h2 class="prv-h2 prv-h2--danger">
            Delete account
          </h2>
          <p class="prv-copy">
            <b>Goes:</b> your profile, passkeys, sessions, remembered chips and Library drafts.
            <b>Stays:</b> your printers keep working; they are released from your account, so you or the next owner can add them again. Published models stay up, credited to “a former member”.
          </p>
        </div>
        <AButton
          v-if="!page.deleting.value"
          variant="danger"
          size="sm"
          write
          data-tid="privacy-delete-btn"
          @click="openDelete"
        >
          Delete account…
        </AButton>
      </div>
    </ACard>

    <ADialog
      :open="deleteOpen"
      danger
      eyebrow="Delete account"
      title="Delete your Muon3D account?"
      @close="deleteOpen = false"
    >
      <p class="prv-dlg-copy">
        Your account is suspended now and deleted on {{ deleteDateText }}. Until then you can sign in and keep it.
      </p>
      <label class="prv-check">
        <input
          v-model="deleteConfirmed"
          type="checkbox"
          data-tid="delete-confirm-checkbox"
        >
        <span>I understand my printers are released from my account</span>
      </label>
      <template #actions>
        <AButton
          data-dialog-cancel
          @click="deleteOpen = false"
        >
          Cancel
        </AButton>
        <AButton
          variant="danger"
          write
          :disabled="!deleteConfirmed"
          :loading="deletingBusy"
          data-tid="delete-confirm-submit"
          @click="confirmDelete"
        >
          Delete account
        </AButton>
      </template>
    </ADialog>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router/composables'
import { accountsApi, ApiProblem, isUnauthorized, redirectToSignIn, type AccountExportItem, type AccountPreferences } from '../../services/account-api'
import { epochSeconds, fullDateText } from '../../services/account-models'
import AButton from '../../ui/AButton.vue'
import ACard from '../../ui/ACard.vue'
import ADialog from '../../ui/ADialog.vue'
import ASwitch from '../../ui/ASwitch.vue'
import { showToast } from '../../ui/toast'
import { useAccountPage } from './page-state'

export default defineComponent({
  name: 'AccountPrivacyPage',
  components: { AButton, ACard, ADialog, ASwitch },
  setup () {
    const page = useAccountPage()
    const route = useRoute()
    const downloading = ref(false)
    const unavailableId = ref('')
    const prefs = ref<AccountPreferences | null>(null)
    const loadError = ref(false)
    const exportsList = ref<AccountExportItem[]>([])
    const savingKey = ref('')
    const requestingExport = ref(false)
    const loadingExports = ref(true)
    let loadGeneration = 0
    const deleteOpen = ref(false)
    const deleteConfirmed = ref(false)
    const deletingBusy = ref(false)

    const autoReportsSupported = computed(() => typeof prefs.value?.auto_reports === 'boolean')
    const autoReportsValue = computed(() => (autoReportsSupported.value ? Boolean(prefs.value?.auto_reports) : true))

    const exportPending = computed(() => exportsList.value.some(exp => ['pending', 'queued', 'building'].includes(exp.status)))
    const selectedExport = computed(() => {
      const id = route.query.export
      // The console lists newest first. An older ready copy is still usable while another builds.
      if (id) return exportsList.value.find(exp => exp.id === id)
      return exportsList.value.find(exp => exp.status === 'ready') ?? exportsList.value[0]
    })

    const canDownload = computed(() => selectedExport.value?.status === 'ready' && selectedExport.value.id !== unavailableId.value)
    const exportNote = computed(() => {
      if (loadingExports.value) return ''
      const exp = selectedExport.value
      if (exp && exp.id === unavailableId.value) return 'That download is no longer available. Request another copy.'
      if (!exp) return route.query.export ? 'That download is unavailable.' : ''
      if (exp.status === 'pending' || exp.status === 'queued' || exp.status === 'building') {
        return "Preparing your download. We'll email you when it's ready."
      }
      if (exp.status === 'ready') {
        return exportPending.value
          ? 'Your download is ready. Another copy is being prepared.'
          : 'Your download is ready.'
      }
      if (exp.status === 'expired') return 'That download has expired.'
      if (exp.status === 'failed') return 'That download failed.'
      return ''
    })

    const deleteDateText = computed(() => fullDateText(Math.floor(Date.now() / 1000) + 14 * 86_400))

    async function load () {
      const generation = ++loadGeneration
      loadingExports.value = true
      const [p, ex] = await Promise.all([
        accountsApi.preferences().catch(err => {
          // Sent to sign-in, or refused a second trip within a minute: then say so, never a silent blank.
          if (isUnauthorized(err) && !redirectToSignIn()) loadError.value = true
          return null
        }),
        accountsApi.exports().catch(() => [])
      ])
      if (generation !== loadGeneration) return
      loadingExports.value = false
      prefs.value = p
      exportsList.value = ex ?? []
    }

    async function togglePref (key: 'auto_reports' | 'email_news', value: boolean) {
      if (!prefs.value) return
      const prev = prefs.value[key]
      prefs.value = { ...prefs.value, [key]: value }
      savingKey.value = key
      try {
        prefs.value = await accountsApi.setPreferences({ [key]: value })
        const label = key === 'auto_reports' ? 'Crash reports' : 'Product emails'
        showToast({ kind: 'success', text: `${label} turned ${value ? 'on' : 'off'}.` })
      } catch (err) {
        prefs.value = { ...prefs.value, [key]: prev }
        showToast({ kind: 'error', text: err instanceof ApiProblem ? (err.title || err.detail) : "That didn't save. Try again." })
      } finally {
        savingKey.value = ''
      }
    }

    async function download () {
      const exp = selectedExport.value
      if (!exp || !canDownload.value || downloading.value) return
      downloading.value = true
      try {
        const zip = await page.withReauth(body => accountsApi.downloadExport(exp.id, body), 'Confirm it’s you to download your data.')
        if (!zip) return
        const link = document.createElement('a')
        link.href = URL.createObjectURL(zip)
        link.download = 'muon3d-export.zip'
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
      } catch (err) {
        if (err instanceof ApiProblem && [404, 410].includes(err.status)) unavailableId.value = exp.id
        showToast({ kind: 'error', text: err instanceof ApiProblem ? (err.detail || err.title) : "Couldn't download your data." })
      } finally {
        downloading.value = false
      }
    }

    async function requestDownload () {
      requestingExport.value = true
      try {
        const res = await page.withReauth(reauth => accountsApi.requestExport(reauth), 'Confirm it’s you to request a copy of your data.')
        if (!res) return
        exportsList.value = [res, ...exportsList.value]
        showToast({ kind: 'success', text: "Download requested. We'll email you when it's ready." })
      } catch (err) {
        showToast({ kind: 'error', text: err instanceof ApiProblem ? (err.title || err.detail) : "Couldn't request download." })
      } finally {
        requestingExport.value = false
      }
    }

    function openDelete () {
      deleteConfirmed.value = false
      deleteOpen.value = true
    }

    async function confirmDelete () {
      if (!deleteConfirmed.value) return
      deletingBusy.value = true
      try {
        const res = await page.withReauth(reauth => accountsApi.deleteAccount(reauth), 'Confirm it’s you to delete your account.')
        if (!res) return
        deleteOpen.value = false
        const when = res.delete_after ? fullDateText(epochSeconds(res.delete_after) ?? Math.floor(Date.now() / 1000) + 14 * 86_400) : deleteDateText.value
        showToast({ kind: 'success', text: `Your account will be deleted on ${when}.` })
        await page.refreshMe()
      } catch (err) {
        showToast({ kind: 'error', text: err instanceof ApiProblem ? (err.title || err.detail) : "Couldn't schedule account deletion." })
      } finally {
        deletingBusy.value = false
      }
    }

    onMounted(load)
    watch(() => page.reloadKey.value, load)

    return {
      page,
      prefs,
      loadError,
      savingKey,
      autoReportsSupported,
      autoReportsValue,
      canDownload,
      downloading,
      download,
      requestingExport,
      loadingExports,
      exportPending,
      exportNote,
      deleteOpen,
      deleteConfirmed,
      deletingBusy,
      deleteDateText,
      togglePref,
      requestDownload,
      openDelete,
      confirmDelete
    }
  }
})
</script>

<style scoped>
.prv-wrap {
  display: contents;
}

.a-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.prv-span-6 {
  grid-column: span 6;
}

.prv-span-12 {
  grid-column: span 12;
}

.prv-copy {
  margin: 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
  line-height: 1.5;
}

.prv-copy b {
  color: var(--m3d-text);
}

.prv-soon {
  color: var(--m3d-text-subtle);
}

.prv-status {
  margin: 8px 0 0;
  color: var(--m3d-accent-text);
  font-size: 13px;
}

.prv-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
}

.prv-row__text {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1 1 auto;
}

.prv-h2 {
  margin: 0;
  font: 600 17px / 1.3 var(--m3d-font-title);
}

.prv-h2--danger {
  color: var(--m3d-danger);
}

.prv-dlg-copy {
  margin: 0;
}

.prv-check {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--m3d-text);
  font-size: 14px;
  cursor: pointer;
}

@media (max-width: 1099px) {
  .prv-span-6,
  .prv-span-12 {
    grid-column: 1 / -1;
  }
}

@media (max-width: 599px) {
  .prv-row {
    flex-direction: column;
  }
}
</style>
