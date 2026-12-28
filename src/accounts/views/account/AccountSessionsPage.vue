<template>
  <div class="ses-wrap">
    <h1 class="a-sr">
      Devices &amp; sessions
    </h1>

    <AErrorCard
      v-if="loadError"
      class="ses-span-12"
      @retry="load"
    />

    <template v-else>
      <ACard
        title="Devices & sessions"
        class="ses-span-12"
        data-tid="sessions-card"
      >
        <template
          v-if="hasOtherDevices"
          #end
        >
          <AButton
            id="sign-out"
            variant="danger"
            size="sm"
            write
            data-tid="sign-out-everywhere-btn"
            @click="confirmEverywhere = true"
          >
            Sign out everywhere else
          </AButton>
        </template>

        <AEmpty
          v-if="!rows.length"
          title="No active sessions"
          line="Your signed-in browsers and apps appear here."
        />

        <div
          v-else
          class="ses-table-wrap"
        >
          <table class="ses-table">
            <thead>
              <tr>
                <th>Device</th>
                <th>Browser or app</th>
                <th>Place</th>
                <th>Last active</th>
                <th class="ses-th-act">
                  <span class="a-sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in rows"
                :key="row.id"
                data-tid="session-row"
              >
                <td class="ses-dev">
                  <b>{{ row.device }}</b>
                  <span
                    v-if="row.current"
                    class="ses-tag"
                    data-tid="session-this-device"
                  >This device</span>
                </td>
                <td>{{ row.browserOrApp }}</td>
                <td :title="row.place === '—' ? 'Place not known' : row.place">
                  {{ row.place }}
                </td>
                <td class="ses-mono">
                  {{ row.lastActive }}
                </td>
                <td class="ses-act">
                  <AButton
                    v-if="!row.current"
                    size="sm"
                    write
                    :loading="signingOutId === row.id"
                    data-tid="session-sign-out-row"
                    @click="signOutDevice(row)"
                  >
                    Sign out
                  </AButton>
                </td>
              </tr>
            </tbody>
          </table>

          <!-- Phone stacked list -->
          <div class="ses-phone-list">
            <div
              v-for="row in rows"
              :key="row.id"
              class="ses-phone-row"
            >
              <div class="ses-phone-main">
                <div class="ses-dev">
                  <b>{{ row.device }}</b>
                  <span
                    v-if="row.current"
                    class="ses-tag"
                  >This device</span>
                </div>
                <div class="ses-phone-meta">
                  {{ row.browserOrApp }} · {{ row.place }} · {{ row.lastActive }}
                </div>
              </div>
              <AButton
                v-if="!row.current"
                size="sm"
                write
                :loading="signingOutId === row.id"
                @click="signOutDevice(row)"
              >
                Sign out
              </AButton>
            </div>
          </div>
        </div>
      </ACard>

      <ACard
        v-if="browsersSupported"
        title="Remembered on"
        class="ses-span-12"
        data-tid="remembered-browsers-card"
      >
        <p class="ses-lead">
          These browsers show this account on their account chooser. Forgetting removes the account from the chooser and keeps all sessions signed in.
        </p>
        <p
          v-if="browserState === 'loading'"
          role="status"
          class="ses-lead"
        >
          Loading remembered browsers…
        </p>
        <AErrorCard
          v-else-if="browserState === 'error'"
          compact
          title="Couldn't load remembered browsers."
          @retry="loadBrowsers"
        />
        <AEmpty
          v-else-if="!browsers.length"
          title="No browser remembers this account"
        />
        <template v-else>
          <div
            v-for="browser in browsers"
            :key="browser.id"
            class="ses-browser"
            data-tid="remembered-browser"
          >
            <span>
              {{ browser.device_label }}
              <span
                v-if="browser.current"
                class="ses-tag"
              >This browser</span>
            </span>
            <AButton
              size="sm"
              write
              :aria-label="`Forget on ${browser.device_label}`"
              :loading="forgetting === browser.id"
              :disabled="Boolean(forgetting)"
              data-tid="forget-browser"
              @click="forget(browser)"
            >
              Forget
            </AButton>
          </div>
        </template>
      </ACard>
    </template>

    <ADialog
      :open="confirmEverywhere"
      danger
      eyebrow="Sign out"
      title="Sign out everywhere else?"
      @close="confirmEverywhere = false"
    >
      <p class="ses-dlg-copy">
        Every other browser and app signed in to your account is signed out now. This device stays signed in.
      </p>
      <template #actions>
        <AButton
          data-dialog-cancel
          @click="confirmEverywhere = false"
        >
          Cancel
        </AButton>
        <AButton
          variant="danger"
          write
          :loading="endingAll"
          data-tid="confirm-sign-out-everywhere"
          @click="signOutEverywhere"
        >
          Sign out
        </AButton>
      </template>
    </ADialog>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onMounted, ref, watch } from 'vue'
import { accountsApi, ApiProblem, isMissingEndpoint, isUnauthorized, redirectToSignIn, type RememberedBrowser } from '../../services/account-api'
import { groupSessionsToDevices, type DeviceSessionRow } from '../../services/account-models'
import AButton from '../../ui/AButton.vue'
import ACard from '../../ui/ACard.vue'
import ADialog from '../../ui/ADialog.vue'
import AEmpty from '../../ui/AEmpty.vue'
import AErrorCard from '../../ui/AErrorCard.vue'
import { showToast } from '../../ui/toast'
import { useAccountPage } from './page-state'

export default defineComponent({
  name: 'AccountSessionsPage',
  components: { AButton, ACard, ADialog, AEmpty, AErrorCard },
  setup () {
    const page = useAccountPage()
    const rows = ref<DeviceSessionRow[]>([])
    const loadError = ref(false)
    const signingOutId = ref('')
    const confirmEverywhere = ref(false)
    const endingAll = ref(false)

    const browsers = ref<RememberedBrowser[]>([])
    const browsersSupported = ref(false)
    const browserState = ref<'loading' | 'ready' | 'error'>('loading')
    const forgetting = ref('')
    let browserRequest = 0

    async function loadBrowsers () {
      const current = ++browserRequest
      browserState.value = 'loading'
      try {
        const list = await accountsApi.rememberedBrowsers()
        if (current !== browserRequest) return
        browsers.value = list ?? []
        browsersSupported.value = list !== null
        browserState.value = 'ready'
      } catch (err) {
        if (current !== browserRequest) return
        if (!browsersSupported.value) return
        if (isUnauthorized(err) && redirectToSignIn()) return
        browserState.value = 'error'
      }
    }

    async function forget (browser: RememberedBrowser) {
      if (forgetting.value || page.writesDisabled.value) return
      forgetting.value = browser.id
      try {
        const removed = await page.withReauth(body => accountsApi.forgetBrowser(browser.id, body), 'Confirm it’s you to forget this browser.')
        if (removed === undefined) return
        if (!removed) throw new Error()
        browsers.value = browsers.value.filter(row => row.id !== browser.id)
        if (browserState.value === 'loading') await loadBrowsers()
        showToast({ kind: 'success', text: `Account forgotten on ${browser.device_label}.` })
      } catch (err) {
        if (isMissingEndpoint(err)) {
          browsersSupported.value = false
          return
        }
        showToast({ kind: 'error', text: 'Couldn’t forget this browser. Try again.' })
      } finally {
        forgetting.value = ''
      }
    }

    const hasOtherDevices = computed(() => rows.value.some(r => !r.current))

    async function load () {
      loadError.value = false
      try {
        const list = await accountsApi.sessions()
        rows.value = groupSessionsToDevices(list)
      } catch (err) {
        if (isUnauthorized(err) && redirectToSignIn()) return
        if (isMissingEndpoint(err)) {
          rows.value = []
          return
        }
        loadError.value = true
      }
    }

    async function signOutDevice (row: DeviceSessionRow) {
      signingOutId.value = row.id
      try {
        try {
          await accountsApi.endDevice(row.id)
        } catch (err) {
          if (isMissingEndpoint(err)) await accountsApi.endSession(row.id)
          else throw err
        }
        rows.value = rows.value.filter(r => r.id !== row.id)
        showToast({ kind: 'success', text: `Signed out of ${row.device}.` })
      } catch (err) {
        showToast({ kind: 'error', text: err instanceof ApiProblem ? (err.title || err.detail) : "Couldn't sign out that device." })
      } finally {
        signingOutId.value = ''
      }
    }

    async function signOutEverywhere () {
      endingAll.value = true
      try {
        const res = await accountsApi.endOtherSessions()
        const ended = res.ended ?? rows.value.filter(r => !r.current).length
        confirmEverywhere.value = false
        await load()
        showToast({
          kind: 'success',
          text: ended === 1 ? 'Signed out of 1 other device.' : `Signed out of ${ended} other devices.`
        })
      } catch (err) {
        showToast({ kind: 'error', text: err instanceof ApiProblem ? (err.title || err.detail) : "Couldn't sign out other devices." })
      } finally {
        endingAll.value = false
      }
    }

    function loadPage () {
      load()
      loadBrowsers()
    }

    onMounted(loadPage)
    watch(() => page.reloadKey.value, loadPage)

    return {
      rows,
      browsers,
      browsersSupported,
      browserState,
      forgetting,
      forget,
      loadBrowsers,
      loadError,
      hasOtherDevices,
      signingOutId,
      confirmEverywhere,
      endingAll,
      load,
      signOutDevice,
      signOutEverywhere
    }
  }
})
</script>

<style scoped>
.ses-wrap {
  display: contents;
}

.a-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.ses-span-12 {
  grid-column: span 12;
}

.ses-lead {
  margin: -4px 0 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.ses-browser {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--m3d-border);
  font-size: 14px;
  overflow-wrap: anywhere;
}

.ses-browser .ses-tag {
  white-space: nowrap;
  margin-left: 6px;
}

.ses-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}

.ses-table thead th {
  height: 36px;
  padding: 0 8px;
  border-bottom: 1px solid var(--m3d-border-strong);
  color: var(--m3d-text-muted);
  font: 500 12px / 1 var(--m3d-font-sans);
  text-align: left;
}

.ses-table tbody td {
  height: 48px;
  padding: 8px;
  border-bottom: 1px solid var(--m3d-border);
}

.ses-table tbody tr:last-child td {
  border-bottom: 0;
}

.ses-table tbody tr:hover {
  background: var(--m3d-hover);
}

.ses-th-act,
.ses-act {
  text-align: right;
}

.ses-dev {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ses-tag {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 8px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-accent-soft);
  color: var(--m3d-accent-text);
  font: 600 11px / 1 var(--m3d-font-sans);
}

.ses-mono {
  font: 400 13px / 1 var(--m3d-font-mono);
  color: var(--m3d-text-muted);
}

.ses-phone-list {
  display: none;
}

.ses-dlg-copy {
  margin: 0;
}

@media (max-width: 1099px) {
  .ses-span-12 {
    grid-column: 1 / -1;
  }
}

@media (max-width: 899px) {
  .ses-table {
    display: none;
  }

  .ses-phone-list {
    display: flex;
    flex-direction: column;
  }

  .ses-phone-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 0;
    border-top: 1px solid var(--m3d-border);
  }

  .ses-phone-row:first-child {
    border-top: 0;
    padding-top: 0;
  }

  .ses-phone-main {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .ses-phone-meta {
    color: var(--m3d-text-muted);
    font-size: 13px;
  }
}
</style>
