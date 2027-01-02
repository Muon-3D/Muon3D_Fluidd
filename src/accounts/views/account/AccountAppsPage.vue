<template>
  <div class="apps-wrap">
    <h1 class="a-sr">
      Connected apps
    </h1>

    <p
      v-if="loading"
      class="apps-span-12"
      role="status"
    >
      Loading connected apps…
    </p>
    <AErrorCard
      v-else-if="loadError"
      class="apps-span-12"
      @retry="load"
    />

    <!-- 6.4a: Coming soon (when no external apps connected) -->
    <ACard
      v-else-if="!apps.length"
      class="apps-span-12"
      data-tid="apps-coming-soon"
    >
      <div class="apps-soon-head">
        <span
          class="apps-glyph"
          aria-hidden="true"
        >
          <AIcon
            name="blocks"
            :size="28"
          />
        </span>
        <div>
          <span class="apps-eyebrow">Coming soon</span>
          <h2 class="apps-title">
            Connect apps from outside Muon3D
          </h2>
          <p class="apps-lead">
            Plugins and services made by other people will be able to work with your printers and your Library, but only after you say yes. When you connect one, it appears here.
          </p>
        </div>
      </div>

      <div class="apps-examples">
        <div class="apps-ex">
          <AIcon
            name="printer"
            :size="20"
            class="apps-ex__ic"
          />
          <b>Plan prints across your printers</b>
          <span>A print-farm planner could queue jobs on your printers and start the next one when a plate is empty.</span>
        </div>
        <div class="apps-ex">
          <AIcon
            name="table"
            :size="20"
            class="apps-ex__ic"
          />
          <b>Keep a record of what you print</b>
          <span>An exporter could copy your print history (files, times, material) into a spreadsheet each week.</span>
        </div>
        <div class="apps-ex">
          <AIcon
            name="scissors"
            :size="20"
            class="apps-ex__ic"
          />
          <b>Add tools to the slicer</b>
          <span>A plugin could add its own supports or checks, then hand the model back to you to print.</span>
        </div>
      </div>

      <div class="apps-promise">
        <b>You will always see</b>
        <ul>
          <li>who made the app, and what it can do, in plain words</li>
          <li>when it was first and last used</li>
          <li>a Disconnect button that stops it at once</li>
        </ul>
      </div>
    </ACard>

    <!-- 6.4b: Connected external apps -->
    <template v-else>
      <ACard
        v-for="app in apps"
        :key="app.client_id"
        class="apps-span-6"
        data-tid="external-app-card"
      >
        <template #header>
          <div class="ext-head">
            <span
              class="ext-mono"
              aria-hidden="true"
            >{{ appMonogram(app.name) }}</span>
            <div class="ext-names">
              <b>{{ app.name || 'External app' }}</b>
              <span>by {{ publisherOf(app) }} · not made by Muon3D{{ app.verified === false ? ' · not checked by Muon3D' : '' }}</span>
            </div>
          </div>
        </template>
        <template #end>
          <AButton
            variant="danger"
            size="sm"
            write
            data-tid="app-disconnect-btn"
            @click="disconnectTarget = app"
          >
            Disconnect
          </AButton>
        </template>

        <div class="ext-sec">
          <span class="ext-kicker">It can</span>
          <ul class="ext-list">
            <li
              v-for="line in describeAppScopes(app.scopes)"
              :key="line"
            >
              {{ line }}
            </li>
          </ul>
        </div>
        <div class="ext-sec">
          <span class="ext-kicker">It can't</span>
          <ul class="ext-list ext-list--cant">
            <li
              v-for="line in cantDoList(app.scopes)"
              :key="line"
            >
              {{ line }}
            </li>
          </ul>
        </div>
        <div class="ext-foot">
          First used {{ firstUsedText(app) }} · last used {{ shortAgo(app.last_used_at) }}
        </div>
      </ACard>
    </template>

    <!-- Always shown: Muon3D's own apps are never listed here (Jack, 30 Nov, R-007) -->
    <ACard
      muted
      class="apps-span-12"
      data-tid="own-apps-note"
    >
      <div class="own-note">
        <div
          class="own-icons"
          aria-hidden="true"
        >
          <span><AIcon
            name="printer"
            :size="16"
          /></span>
          <span><AIcon
            name="library"
            :size="16"
          /></span>
          <span><AIcon
            name="layers"
            :size="16"
          /></span>
          <span><AIcon
            name="smartphone"
            :size="16"
          /></span>
        </div>
        <p class="own-text">
          <b>Your Muon3D apps aren't listed here.</b> {{ product }}, the Library, the slicer and the Muon3D app come with your Muon3D account, so there is nothing to connect or disconnect.
        </p>
      </div>
    </ACard>

    <ADialog
      :open="Boolean(disconnectTarget)"
      danger
      eyebrow="Disconnect app"
      :title="`Disconnect ${disconnectTarget?.name || 'this app'}?`"
      @close="disconnectTarget = null"
    >
      <p class="dlg-copy">
        It stops working with your account at once. To use it again you would connect it again and approve what it can do.
      </p>
      <template #actions>
        <AButton
          data-dialog-cancel
          @click="disconnectTarget = null"
        >
          Cancel
        </AButton>
        <AButton
          variant="danger"
          write
          :loading="disconnecting"
          data-tid="confirm-disconnect-app"
          @click="confirmDisconnect"
        >
          Disconnect
        </AButton>
      </template>
    </ADialog>
  </div>
</template>

<script lang="ts">
import { defineComponent, onMounted, ref, watch } from 'vue'
import { accountsApi, ApiProblem, isMissingEndpoint, isUnauthorized, redirectToSignIn, type AccountConnectedApp } from '../../services/account-api'
import { appMonogram, cantDoList, dayText, describeAppScopes, filterExternalApps, shortAgo } from '../../services/account-models'
import AButton from '../../ui/AButton.vue'
import ACard from '../../ui/ACard.vue'
import ADialog from '../../ui/ADialog.vue'
import AErrorCard from '../../ui/AErrorCard.vue'
import AIcon from '../../ui/AIcon.vue'
import { showToast } from '../../ui/toast'
import { useAccountPage } from './page-state'
import { PRODUCT_FULL } from '@/services/suite/product-name'

export default defineComponent({
  name: 'AccountAppsPage',
  components: { AButton, ACard, ADialog, AErrorCard, AIcon },
  setup () {
    const page = useAccountPage()
    const apps = ref<AccountConnectedApp[]>([])
    const loading = ref(true)
    const loadError = ref(false)
    const disconnectTarget = ref<AccountConnectedApp | null>(null)
    const disconnecting = ref(false)

    function publisherOf (app: AccountConnectedApp): string {
      if (app.publisher) return app.publisher
      if (app.client_uri) {
        try {
          return new URL(app.client_uri).host
        } catch {
          // fall through
        }
      }
      return 'an unknown publisher'
    }

    function firstUsedText (app: AccountConnectedApp): string {
      const ts = app.first_used_at ?? app.approved_at
      return ts ? dayText(ts) : 'unknown'
    }

    async function load () {
      loading.value = true
      loadError.value = false
      try {
        const raw = await accountsApi.connectedApps()
        apps.value = filterExternalApps(raw)
      } catch (err) {
        if (isUnauthorized(err) && redirectToSignIn()) return
        if (isMissingEndpoint(err)) {
          apps.value = []
          return
        }
        loadError.value = true
      } finally {
        loading.value = false
      }
    }

    async function confirmDisconnect () {
      const target = disconnectTarget.value
      if (!target) return
      disconnecting.value = true
      try {
        await accountsApi.disconnectApp(target.client_id)
        apps.value = apps.value.filter(a => a.client_id !== target.client_id)
        showToast({ kind: 'success', text: `${target.name || 'App'} disconnected.` })
        disconnectTarget.value = null
      } catch (err) {
        showToast({ kind: 'error', text: err instanceof ApiProblem ? (err.title || err.detail) : "Couldn't disconnect app." })
      } finally {
        disconnecting.value = false
      }
    }

    onMounted(load)
    watch(() => page.reloadKey.value, load)

    return {
      product: PRODUCT_FULL,
      apps,
      loading,
      loadError,
      disconnectTarget,
      disconnecting,
      load,
      publisherOf,
      firstUsedText,
      appMonogram,
      describeAppScopes,
      cantDoList,
      shortAgo,
      confirmDisconnect
    }
  }
})
</script>

<style scoped>
.apps-wrap {
  display: contents;
}

.a-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.apps-span-12 {
  grid-column: span 12;
}

.apps-span-6 {
  grid-column: span 6;
}

.apps-soon-head {
  display: flex;
  align-items: flex-start;
  gap: 16px;
}

.apps-glyph {
  display: grid;
  place-items: center;
  flex: none;
  width: 52px;
  height: 52px;
  border-radius: var(--m3d-radius-float);
  background: var(--m3d-surface-2);
  color: var(--m3d-text-muted);
}

.apps-eyebrow {
  color: var(--m3d-accent-text);
  font: 600 12px / 1 var(--m3d-font-sans);
}

.apps-title {
  margin: 4px 0 6px;
  font: 600 20px / 1.25 var(--m3d-font-title);
}

.apps-lead {
  margin: 0;
  max-width: 62ch;
  color: var(--m3d-text-muted);
  font-size: 14px;
  line-height: 1.5;
}

.apps-examples {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.apps-ex {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 14px;
  border-radius: var(--m3d-radius-float);
  background: var(--m3d-fill-2);
}

.apps-ex__ic {
  color: var(--m3d-accent);
}

.apps-ex b {
  font-size: 14px;
  font-weight: 600;
}

.apps-ex span {
  color: var(--m3d-text-muted);
  font-size: 13px;
  line-height: 1.45;
}

.apps-promise {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 14px;
}

.apps-promise ul,
.ext-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
  line-height: 1.45;
}

.apps-promise li::marker,
.ext-list li::marker {
  color: var(--m3d-accent);
}

.ext-list--cant {
  color: var(--m3d-text-muted);
}

.ext-list--cant li::marker {
  color: var(--m3d-text-subtle);
}

.ext-head {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.ext-mono {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 11px;
  background: var(--m3d-surface-2);
  color: var(--m3d-text);
  font: 600 13px / 1 var(--m3d-font-sans);
}

.ext-names {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ext-names b {
  font-size: 15px;
  font-weight: 600;
}

.ext-names span {
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.ext-sec {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ext-kicker {
  color: var(--m3d-text-muted);
  font: 600 12px / 1 var(--m3d-font-sans);
}

.ext-foot {
  color: var(--m3d-text-muted);
  font: 500 12px / 1.3 var(--m3d-font-mono);
}

.own-note {
  display: flex;
  align-items: center;
  gap: 16px;
}

.own-icons {
  display: flex;
  gap: 6px;
  flex: none;
}

.own-icons span {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: var(--m3d-surface);
  color: var(--m3d-text-muted);
}

.own-text {
  margin: 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
  line-height: 1.45;
}

.own-text b {
  color: var(--m3d-text);
}

.dlg-copy {
  margin: 0;
}

@media (max-width: 1099px) {
  .apps-span-12,
  .apps-span-6 {
    grid-column: 1 / -1;
  }
}

@media (max-width: 899px) {
  .apps-examples {
    grid-template-columns: minmax(0, 1fr);
  }

  .own-note {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
