<template>
  <div class="ov-wrap">
    <h1 class="a-sr">
      Overview
    </h1>

    <AccountInvites />

    <p
      v-if="staffAdded"
      class="ov-staff-added"
      role="status"
      data-tid="passkey-next-sign-in"
    >
      {{ words.nextSignIn }}
      <router-link
        v-if="!staffAdded.app"
        to="/account/security"
      >
        {{ words.setUpApp }}
      </router-link>
    </p>

    <!-- Row 1 Left: Printers card (span 8) -->
    <ACard
      class="ov-printers"
      data-tid="overview-printers"
    >
      <template #header>
        <h2 class="ov-h2">
          Printers
          <span
            class="ov-count"
            data-tid="overview-printers-count"
          >{{ allRows.length }}</span>
        </h2>
      </template>
      <template #end>
        <a
          :href="findPrinterUrl"
          class="pr-footer__link"
          data-tid="account-find-printer"
        >Add a printer</a>
      </template>

      <div
        v-if="!printersReady"
        class="ov-skel-rows"
        data-tid="overview-printers-loading"
        aria-hidden="true"
      >
        <div
          v-for="n in 3"
          :key="n"
          class="ov-skel-row"
        >
          <span class="ov-skel ov-skel--disc" />
          <span class="ov-skel-bars">
            <span class="ov-skel ov-skel--bar" />
            <span class="ov-skel ov-skel--bar ov-skel--short" />
          </span>
        </div>
      </div>

      <AEmpty
        v-else-if="!allRows.length"
        title="No printers on your account yet"
        :line="`Add one in ${product}: it finds printers on your network and over Bluetooth.`"
      >
        <AButton
          :href="controlUrl + '/'"
          external
          size="sm"
        >
          Open {{ product }}
        </AButton>
      </AEmpty>

      <template v-else>
        <div
          class="pr-head"
          aria-hidden="true"
        >
          <span />
          <span>Printer</span>
          <span>State</span>
          <span>Connection</span>
          <span class="pr-right">Last used</span>
        </div>
        <div class="pr-list">
          <div
            v-for="row in visibleRows"
            :key="row.id"
            class="pr-row"
            data-tid="overview-printer-row"
          >
            <span
              class="pr-thumb"
              aria-hidden="true"
            >
              <img
                :src="m1Small"
                alt=""
                width="44"
                height="44"
                class="pr-thumb__img"
              >
            </span>
            <span class="pr-name-col">
              <a
                :href="row.controlHref"
                class="pr-name"
                :title="row.name"
              >{{ row.name }}</a>
              <span
                v-if="row.hasJobState || row.shareLine"
                class="pr-sub"
                :title="row.hasJobState ? row.subLine : row.shareLine"
              >{{ row.hasJobState ? row.subLine : row.shareLine }}</span>
            </span>
            <PrinterState
              v-if="row.hasJobState"
              :row="row"
            />
            <span
              v-else
              class="pr-state-col"
            >
              <span
                class="pr-status"
                data-tid="overview-printer-status"
              >Status in {{ product }}</span>
              <a
                :href="row.controlHref"
                class="pr-open"
                :aria-label="`Open ${row.name} in ${product}`"
                data-tid="overview-printer-open"
              >Open in {{ product }}</a>
            </span>
            <span class="pr-conn">
              <template v-if="row.hasConnection">
                <AIcon
                  :name="row.connIcon"
                  :size="15"
                />
                <span :title="row.connTitle">{{ row.connLabel }}</span>
              </template>
            </span>
            <span class="pr-lu">{{ row.lastUsedText }}</span>
          </div>
        </div>

        <div class="pr-footer">
          <span class="pr-footer__meta">{{ footerMeta }}</span>
          <router-link
            :to="allRows.length > 5 ? '/account/printers?view=list' : '/account/printers'"
            class="pr-footer__link"
            data-tid="overview-printers-more"
          >
            <span>{{ allRows.length > 5 ? `View all ${allRows.length} printers` : 'Manage printers' }}</span>
            <AIcon
              name="arrow-right"
              :size="14"
            />
          </router-link>
        </div>
      </template>
    </ACard>

    <!-- Row 1 Right: Security check-up + Recent sign-ins (span 4) -->
    <div class="ov-side">
      <ACard
        title="Security check-up"
        class="ov-checkup"
        data-tid="overview-checkup"
      >
        <div
          v-if="!meReady"
          class="chk-body"
          data-tid="checkup-loading"
          aria-hidden="true"
        >
          <span class="ov-skel ov-skel--ring" />
          <span class="ov-skel-bars">
            <span class="ov-skel ov-skel--bar" />
            <span class="ov-skel ov-skel--bar ov-skel--short" />
          </span>
        </div>
        <div
          v-else
          class="chk-body"
        >
          <svg
            class="chk-ring"
            width="104"
            height="104"
            viewBox="0 0 84 84"
            role="img"
            :aria-label="`${checkupInfo.done} of 3 security steps done`"
          >
            <g
              v-for="(arc, i) in ringArcs"
              :key="i"
            >
              <path
                v-for="(strand, j) in arc.strands"
                :key="j"
                :d="strand"
                fill="none"
                :stroke="arc.done ? 'var(--m3d-accent)' : 'var(--m3d-border-strong)'"
                stroke-width="1.35"
                stroke-linecap="round"
              />
            </g>
            <text
              x="42"
              y="40"
              text-anchor="middle"
              class="chk-ring__num"
            >{{ checkupInfo.done }} of 3</text>
            <text
              x="42"
              y="53"
              text-anchor="middle"
              class="chk-ring__lbl"
            >DONE</text>
          </svg>

          <div class="chk-copy">
            <template v-if="checkupInfo.next">
              <div class="chk-kicker">
                Next step
              </div>
              <div class="chk-next">
                {{ checkupInfo.next.nextText }}
              </div>
              <p
                v-if="checkupInfo.note"
                class="chk-note"
                data-tid="checkup-note"
              >
                {{ checkupInfo.note }}
              </p>
            </template>
            <template v-else>
              <div class="chk-next">
                All done
              </div>
              <p class="chk-note">
                Your account is well protected.
              </p>
            </template>
          </div>
        </div>

        <div
          v-if="meReady && checkupInfo.next"
          class="chk-action"
        >
          <AButton
            variant="primary"
            size="sm"
            write
            :icon="checkupInfo.next.id === 'verify' ? 'mail' : 'key-round'"
            :loading="checkupBusy"
            data-tid="checkup-action"
            @click="runCheckupAction"
          >
            {{ checkupInfo.next.actionLabel }}
          </AButton>
        </div>
      </ACard>

      <ACard
        title="Recent sign-ins"
        class="ov-signins"
        data-tid="overview-signins"
      >
        <AErrorCard
          v-if="signInState === 'error'"
          compact
          title="Couldn't load your recent sign-ins."
          @retry="loadSignIns"
        />
        <div
          v-else-if="signInState === 'loading'"
          class="ov-skel-rows"
          aria-hidden="true"
        >
          <span class="ov-skel ov-skel--bar" />
          <span class="ov-skel ov-skel--bar ov-skel--short" />
        </div>
        <p
          v-else-if="!signIns.length"
          class="ov-muted"
        >
          No sign-ins yet.
        </p>
        <div
          v-else
          class="si-list"
        >
          <div
            v-for="item in signIns"
            :key="item.id"
            class="si-row"
          >
            <span
              class="si-disc"
              aria-hidden="true"
            >
              <AIcon
                :name="item.icon"
                :size="16"
              />
            </span>
            <div class="si-text">
              <div class="si-dev">
                {{ item.device }}
              </div>
              <div class="si-meta">
                {{ item.meta }}
              </div>
            </div>
          </div>
        </div>
      </ACard>
    </div>

    <!-- Row 2: Printing activity spool (span 12) -->
    <ACard
      class="ov-span-12 ov-spool"
      data-tid="overview-spool"
    >
      <template #header>
        <h2 class="ov-h2">
          Printing activity
          <span class="ov-sub">last 12 months</span>
        </h2>
      </template>
      <template
        v-if="spool.printers.length"
        #end
      >
        <AMenu
          label="Filter printing activity by printer"
          :width="200"
        >
          <template #trigger>
            <button
              type="button"
              class="sp-chip"
              data-tid="spool-printer-filter"
            >
              <span>{{ activeSpoolPrinterName }}</span>
              <AIcon
                name="chevron-down"
                :size="14"
              />
            </button>
          </template>
          <template #default="{ close }">
            <button
              type="button"
              class="sp-opt"
              @click="spoolFilter = null; close()"
            >
              All printers
            </button>
            <button
              v-for="p in spool.printers"
              :key="p.id"
              type="button"
              class="sp-opt"
              @click="spoolFilter = p.id; close()"
            >
              {{ p.name }}
            </button>
          </template>
        </AMenu>
      </template>

      <AErrorCard
        v-if="spoolState === 'error'"
        compact
        title="Couldn't load your printing activity."
        @retry="loadSpool"
      />
      <div
        v-else-if="spoolState === 'loading'"
        class="sp-grid"
        data-tid="spool-loading"
        aria-hidden="true"
      >
        <span class="ov-skel ov-skel--spool" />
        <span />
        <span class="sp-stats">
          <span
            v-for="n in 4"
            :key="n"
            class="ov-skel ov-skel--bar"
          />
        </span>
      </div>
      <div
        v-else
        class="sp-grid"
      >
        <div
          class="sp-svg-wrap"
          role="group"
          aria-label="Days on the spool. Use the arrow keys to move between days."
          tabindex="0"
          @keydown="onSpoolKey"
        >
          <svg
            class="sp-svg"
            width="340"
            height="340"
            viewBox="-182 -182 364 364"
            role="img"
            :aria-label="`A spool wound with the last 12 months of printing: a box for every day, one turn is 53 weeks and each ring is a weekday; ${spool.totalHours} hours in all`"
          >
            <circle
              r="160"
              fill="none"
              stroke="var(--m3d-border)"
            />
            <path
              v-for="cell in spoolCells"
              :key="cell.day.key"
              :d="cell.d"
              :fill="cell.fill"
              data-tid="spool-cell"
              @pointerenter="selectedIndex = cell.day.index"
            />
            <path
              v-if="selectedCell"
              :d="selectedCell.d"
              fill="none"
              stroke="var(--m3d-text)"
              stroke-width="1.5"
            />
            <g v-if="leader">
              <line
                :x1="leader.x"
                :y1="leader.y"
                x2="176"
                :y2="leader.y"
                stroke="var(--m3d-text-muted)"
              />
              <circle
                :cx="leader.x"
                :cy="leader.y"
                r="3.2"
                fill="var(--m3d-text)"
              />
            </g>
            <circle
              r="56"
              fill="var(--m3d-surface)"
              stroke="var(--m3d-border)"
            />
            <text
              y="-4"
              text-anchor="middle"
              dominant-baseline="central"
              class="sp-hub__big"
            >{{ spool.totalHours }} h</text>
            <text
              y="19"
              text-anchor="middle"
              dominant-baseline="central"
              class="sp-hub__sub"
            >of printing</text>
            <text
              v-for="lbl in spoolMonths"
              :key="lbl.week"
              :x="lbl.x"
              :y="lbl.y"
              text-anchor="middle"
              class="sp-month"
            >{{ lbl.text }}</text>
          </svg>
        </div>

        <div
          class="sp-detail"
          aria-live="polite"
        >
          <span
            class="a-sr"
            role="status"
            data-tid="spool-announce"
          >{{ announceText }}</span>
          <template v-if="spool.empty">
            <div class="sp-empty-title">
              Activity appears as your printers report it
            </div>
            <p class="sp-empty-line">
              {{ product }} sends each day's printing time when it connects to a printer you own.
            </p>
          </template>
          <template v-else-if="selectedDay">
            <div class="sp-eyebrow">
              {{ selectedDay.n === 0 ? 'No prints' : selectedDay.n === 1 ? '1 print' : `${selectedDay.n} prints` }}
            </div>
            <div class="sp-date-row">
              <b>{{ formatDayTitle(selectedDay.date) }}</b>
              <span class="sp-dur">{{ formatHours(selectedDay.hours) }}</span>
            </div>
            <ul
              v-if="selectedDay.by_printer.length"
              class="sp-plist"
            >
              <li
                v-for="bp in selectedDay.by_printer"
                :key="bp.printer_id"
                class="sp-pitem"
              >
                <span class="sp-dot" />
                <span class="sp-pname">{{ printerNameById(bp.printer_id) }}</span>
                <span class="sp-ptime">{{ formatHours(bp.print_seconds / 3600) }}</span>
                <span class="sp-psub">{{ bp.prints === 1 ? '1 print' : `${bp.prints} prints` }}</span>
              </li>
            </ul>
            <p
              v-else
              class="ov-muted"
            >
              No finished prints recorded on this day.
            </p>
          </template>
        </div>

        <div class="sp-stats-col">
          <div
            class="sp-stats"
            :class="{ 'sp-stats--three': !spool.busiest }"
          >
            <div class="sp-stat">
              <b>{{ spool.totalHours }} <small>h</small></b>
              <span>{{ spoolFilter ? `printing, ${activeSpoolPrinterName}` : 'printing, all printers' }}</span>
            </div>
            <div class="sp-stat">
              <b>{{ spool.totalPrints }}</b>
              <span>prints finished</span>
            </div>
            <div class="sp-stat">
              <b>{{ spool.activeDays }} <small>of {{ spool.days.length }}</small></b>
              <span>days with a print</span>
            </div>
            <div
              v-if="spool.busiest"
              class="sp-stat"
            >
              <b class="sp-stat__name">{{ spool.busiest.name }}</b>
              <span>busiest printer · {{ spool.busiest.hours }} h</span>
            </div>
          </div>

          <div class="sp-legend">
            <p>Each box is one day. A turn is 53 weeks, each ring a weekday, starting at the top and running clockwise to today. A deeper colour means more hours. Point at a box to see that day's prints.</p>
            <div class="sp-scale">
              <span>less</span>
              <span
                v-for="lvl in [0, 1, 2, 3, 4]"
                :key="lvl"
                class="sp-swatch"
                :style="{ background: levelFill(lvl) }"
              />
              <span>more</span>
            </div>
          </div>
        </div>
      </div>
    </ACard>

    <!-- Row 3: Recent activity (span 12) -->
    <ACard
      id="recent-activity"
      title="Recent activity"
      class="ov-span-12 ov-activity"
      data-tid="overview-activity"
    >
      <template
        v-if="activityState === 'ready' && (activityItems.length > 5 || nextCursor)"
        #end
      >
        <AButton
          variant="text"
          size="sm"
          :loading="moreBusy"
          data-tid="activity-toggle"
          @click="toggleActivity"
        >
          {{ showAllActivity ? 'Show less' : 'See all' }}
        </AButton>
      </template>

      <AErrorCard
        v-if="activityState === 'error'"
        compact
        title="Couldn't load your recent activity."
        @retry="loadActivity"
      />
      <div
        v-else-if="activityState === 'loading'"
        class="ov-skel-rows"
        aria-hidden="true"
      >
        <span
          v-for="n in 3"
          :key="n"
          class="ov-skel ov-skel--bar"
        />
      </div>
      <p
        v-else-if="!visibleActivity.length"
        class="ov-muted"
      >
        Nothing yet.
      </p>
      <div
        v-else
        class="act-list"
      >
        <div
          v-for="item in visibleActivity"
          :key="item.id"
          class="act-row"
          data-tid="activity-row"
        >
          <AIcon
            :name="item.icon"
            :size="18"
            class="act-icon"
          />
          <span class="act-sentence">{{ item.sentence }}</span>
          <span
            v-if="item.detail"
            class="act-detail"
            :title="item.detail"
          >{{ item.detail }}</span>
          <span class="act-time">{{ item.timeText }}</span>
        </div>
        <div
          v-if="showAllActivity && nextCursor"
          class="act-more"
        >
          <AButton
            variant="text"
            size="sm"
            :loading="moreBusy"
            data-tid="activity-more"
            @click="loadMoreActivity"
          >
            Show more
          </AButton>
        </div>
        <p
          v-if="moreError"
          class="ov-muted"
        >
          Couldn't load more. Try again.
        </p>
      </div>
    </ACard>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router/composables'
import m1Small from '@/assets/m1/m1-thumb.webp'
import { formatHours, level, moveCell, SPOOL_SWEEP, spoolPath } from '@/services/history/year'
import { cancelledPasskey, passkeysSupported } from '@/services/account/webauthn'
import { CONTROL_URL, FIND_PRINTER_URL } from '../../services/links'
import { accountsApi, confirmationMessage, type AccountActivityResponse, type AccountEventItem } from '../../services/account-api'
import {
  checkup,
  extractRecentSignIns,
  formatActivityEvent,
  formatPrinterRow,
  mapActivityToSpool,
  sortPrinterRows
} from '../../services/account-models'
import AButton from '../../ui/AButton.vue'
import ACard from '../../ui/ACard.vue'
import AEmpty from '../../ui/AEmpty.vue'
import AErrorCard from '../../ui/AErrorCard.vue'
import AIcon from '../../ui/AIcon.vue'
import AMenu from '../../ui/AMenu.vue'
import { showToast } from '../../ui/toast'
import { hasStaffRole } from '../../services/confirmation'
import { words } from '../../services/words'
import { enrollPasskey } from './enroll-passkey'
import { useAccountPage, useReadingClock } from './page-state'
import PrinterState from './PrinterState.vue'
import { PRODUCT_FULL } from '@/services/suite/product-name'

const LEVEL_TONES = [0, 28, 52, 78, 100]
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function levelFill (lvl: number): string {
  return lvl === 0
    ? 'var(--m3d-surface-2)'
    : `color-mix(in srgb, var(--m3d-accent) ${LEVEL_TONES[lvl]}%, var(--m3d-surface-2))`
}

function arcPath (r: number, startDeg: number, sweepDeg: number): string {
  const a0 = (startDeg * Math.PI) / 180
  const a1 = ((startDeg + sweepDeg) * Math.PI) / 180
  const x0 = 42 + r * Math.cos(a0)
  const y0 = 42 + r * Math.sin(a0)
  const x1 = 42 + r * Math.cos(a1)
  const y1 = 42 + r * Math.sin(a1)
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`
}

export default defineComponent({
  name: 'AccountOverviewPage',
  components: { AccountInvites: () => import('./AccountInvites.vue'), AButton, ACard, AEmpty, AErrorCard, AIcon, AMenu, PrinterState },
  setup () {
    const page = useAccountPage()
    const now = useReadingClock()
    const route = useRoute()
    // Set for staff after a passkey was added. `app`: they have an authenticator app.
    const staffAdded = ref<{ app: boolean }>()
    const router = useRouter()
    type CardState = 'loading' | 'ready' | 'error'
    const signInEvents = ref<AccountEventItem[]>([])
    const activityEvents = ref<AccountEventItem[]>([])
    const nextCursor = ref<string | null>(null)
    const activity = ref<AccountActivityResponse | null>(null)
    const signInState = ref<CardState>('loading')
    const activityState = ref<CardState>('loading')
    const spoolState = ref<CardState>('loading')
    const moreBusy = ref(false)
    const moreError = ref(false)
    const spoolFilter = ref<string | null>(typeof route.query.spool === 'string' && route.query.spool ? route.query.spool : null)
    const selectedIndex = ref<number | null>(null)
    const showAllActivity = ref(false)
    const checkupBusy = ref(false)
    const printersReady = computed(() => page.printersLoaded.value)
    const meReady = computed(() => Boolean(page.me.value))

    const allRows = computed(() => sortPrinterRows(page.printers.value.map(p => formatPrinterRow(p, now()))))
    const visibleRows = computed(() => allRows.value.slice(0, 5))

    const footerMeta = computed(() => {
      const total = allRows.value.length
      if (total > 5) {
        const order = allRows.value.some(r => r.pill === 'printing') ? 'printing first, then most recently used' : 'most recently used first'
        return `5 of ${total} · ${order}`
      }
      const yours = allRows.value.filter(r => !r.shared).length
      const shared = total - yours
      const parts: string[] = []
      if (yours) parts.push(`${yours} yours`)
      if (shared) parts.push(`${shared} shared with you`)
      return parts.join(' · ')
    })

    const checkupInfo = computed(() => {
      if (!page.me.value) {
        return { done: 0 as const, steps: [], next: null, note: null }
      }
      return checkup(page.me.value)
    })

    const ringArcs = computed(() => {
      const radiiDone = [30, 33.4, 36.8, 40.2]
      const radiiOpen = [30, 40.2]
      return [0, 1, 2].map(idx => {
        const done = idx < checkupInfo.value.done
        const start = -84 + idx * 120
        const radii = done ? radiiDone : radiiOpen
        return { done, strands: radii.map(r => arcPath(r, start, 108)) }
      })
    })

    const signIns = computed(() => extractRecentSignIns(signInEvents.value))

    const printerNameById = (id: string) =>
      page.printers.value.find(p => p.id === id)?.name ||
      activity.value?.printers.find(p => p.id === id)?.name ||
      id

    const activityItems = computed(() =>
      activityEvents.value
        .map(e => formatActivityEvent(e, printerNameById))
        .filter((item): item is NonNullable<typeof item> => item !== null)
    )

    const visibleActivity = computed(() =>
      showAllActivity.value ? activityItems.value : activityItems.value.slice(0, 5)
    )

    const spool = computed(() => mapActivityToSpool(activity.value, spoolFilter.value))

    const spoolCells = computed(() =>
      spool.value.days.map(day => ({
        day,
        d: spoolPath(day, spool.value.weeks),
        fill: levelFill(level(day, 'hours'))
      }))
    )

    const spoolMonths = computed(() => {
      const startDeg = -90 + (360 - SPOOL_SWEEP) / 2
      const step = SPOOL_SWEEP / spool.value.weeks
      // The drawing marks the first month, three quarter turns and the current month.
      // A month's first Monday seldom lands exactly on one of these five spokes.
      const last = spool.value.days[spool.value.days.length - 1].date
      const month = new Intl.DateTimeFormat('en', { month: 'short' })
      return [0, 13, 26, 39, spool.value.weeks - 1].map((week, index) => {
        const offset = Math.min(index * 3, 11) - 11
        const date = new Date(last.getFullYear(), last.getMonth() + offset, 1)
        const rad = (startDeg + (week + 0.5) * step) * Math.PI / 180
        return {
          week,
          text: month.format(date).toUpperCase(),
          x: (167 * Math.cos(rad)).toFixed(1),
          y: (167 * Math.sin(rad) + 3).toFixed(1)
        }
      })
    })

    const defaultDayIndex = computed(() => {
      const days = spool.value.days
      for (let i = days.length - 1; i >= 0; i--) {
        if (days[i].n > 0) return i
      }
      return Math.max(0, days.length - 1)
    })

    const selectedDay = computed(() => {
      const idx = selectedIndex.value ?? defaultDayIndex.value
      return spool.value.days[idx] ?? null
    })

    const selectedCell = computed(() => {
      const idx = selectedIndex.value ?? defaultDayIndex.value
      return spoolCells.value[idx] ?? null
    })

    const leader = computed(() => {
      const day = selectedDay.value
      if (!day || spool.value.empty) return null
      const startDeg = -90 + (360 - SPOOL_SWEEP) / 2
      const deg = startDeg + (day.week + 0.5) * (SPOOL_SWEEP / spool.value.weeks)
      const rad = (deg * Math.PI) / 180
      return { x: +(160 * Math.cos(rad)).toFixed(1), y: +(160 * Math.sin(rad)).toFixed(1) }
    })

    const announceText = computed(() => {
      const day = selectedDay.value
      if (!day || spool.value.empty) return ''
      const when = `${formatDayTitle(day.date)} ${day.date.getFullYear()}`
      return day.n === 0
        ? `${when}: no prints`
        : `${when}: ${day.n === 1 ? '1 print' : `${day.n} prints`}, ${formatHours(day.hours)}`
    })

    watch(spoolFilter, id => {
      selectedIndex.value = null
      const query = { ...route.query }
      if (id) query.spool = id
      else delete query.spool
      router.replace({ query }).catch(() => {})
    })

    const activeSpoolPrinterName = computed(() => {
      if (!spoolFilter.value) return 'All printers'
      return spool.value.printers.find(p => p.id === spoolFilter.value)?.name ?? 'All printers'
    })

    function onSpoolKey (event: KeyboardEvent) {
      if (event.key === 'Escape') {
        selectedIndex.value = null
        return
      }
      const cur = selectedIndex.value ?? defaultDayIndex.value
      const next = moveCell(cur, event.key, spool.value.days.length, event.ctrlKey)
      if (next !== cur) {
        event.preventDefault()
        selectedIndex.value = next
      }
    }

    function formatDayTitle (date: Date): string {
      return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`
    }

    async function loadSignIns () {
      signInState.value = 'loading'
      try {
        signInEvents.value = (await accountsApi.activityLog({ kind: 'sign_in', limit: 3 })).items
        signInState.value = 'ready'
      } catch {
        signInState.value = 'error'
      }
    }

    async function loadActivity () {
      activityState.value = 'loading'
      moreError.value = false
      try {
        const res = await accountsApi.activityLog({ limit: 5 })
        activityEvents.value = res.items
        nextCursor.value = res.next_cursor
        showAllActivity.value = false
        activityState.value = 'ready'
      } catch {
        activityState.value = 'error'
      }
    }

    async function loadSpool () {
      spoolState.value = 'loading'
      try {
        activity.value = await accountsApi.activity(371)
        // A ?spool= id that is not one of the account's printers falls back to all printers.
        if (spoolFilter.value && !activity.value?.printers.some(p => p.id === spoolFilter.value)) {
          spoolFilter.value = null
        }
        spoolState.value = 'ready'
      } catch {
        spoolState.value = 'error'
      }
    }

    async function loadMoreActivity () {
      if (moreBusy.value || !nextCursor.value) return
      moreBusy.value = true
      moreError.value = false
      try {
        const res = await accountsApi.activityLog({ limit: 20, cursor: nextCursor.value })
        activityEvents.value = [...activityEvents.value, ...res.items]
        nextCursor.value = res.next_cursor
      } catch {
        moreError.value = true
      } finally {
        moreBusy.value = false
      }
    }

    async function toggleActivity () {
      if (showAllActivity.value) {
        showAllActivity.value = false
        return
      }
      showAllActivity.value = true
      if (nextCursor.value) await loadMoreActivity()
    }

    function loadSecondary () {
      return Promise.all([loadSignIns(), loadActivity(), loadSpool()])
    }

    async function runCheckupAction () {
      const next = checkupInfo.value.next
      if (checkupBusy.value || !next) return
      checkupBusy.value = true
      try {
        if (next.id === 'verify') {
          await accountsApi.resendVerification()
          showToast({ kind: 'success', text: `We sent a new link to ${page.me.value?.account.email || 'your email'}.` })
        } else {
          if (!passkeysSupported()) {
            showToast({ kind: 'warning', text: "This browser can't make passkeys." })
            return
          }
          if (!await enrollPasskey(page)) return
          showToast({ kind: 'success', text: 'Passkey added.' })
          const me = page.me.value
          staffAdded.value = hasStaffRole(me) ? { app: Boolean(me?.sign_in?.two_step) } : undefined
          await page.refreshMe()
          await loadSecondary()
        }
      } catch (err) {
        if (cancelledPasskey(err)) return
        const msg = next.id === 'verify' ? 'Couldn’t send the link. Try again.' : confirmationMessage(err)
        showToast({ kind: 'error', text: msg })
      } finally {
        checkupBusy.value = false
      }
    }

    onMounted(loadSecondary)
    watch(() => page.reloadKey.value, loadSecondary)

    return {
      product: PRODUCT_FULL,
      staffAdded,
      words,
      m1Small,
      controlUrl: CONTROL_URL,
      findPrinterUrl: FIND_PRINTER_URL,
      allRows,
      visibleRows,
      printersReady,
      meReady,
      signInState,
      activityState,
      spoolState,
      nextCursor,
      moreBusy,
      moreError,
      leader,
      announceText,
      loadSignIns,
      loadActivity,
      loadSpool,
      loadMoreActivity,
      toggleActivity,
      footerMeta,
      checkupInfo,
      ringArcs,
      checkupBusy,
      signIns,
      activityItems,
      visibleActivity,
      showAllActivity,
      spool,
      spoolFilter,
      spoolCells,
      spoolMonths,
      selectedIndex,
      selectedDay,
      selectedCell,
      activeSpoolPrinterName,
      levelFill,
      formatHours,
      formatDayTitle,
      printerNameById,
      onSpoolKey,
      runCheckupAction
    }
  }
})
</script>

<style scoped>
.ov-staff-added {
  grid-column: 1 / -1;
  margin: 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.ov-wrap {
  display: contents;
}

.a-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.ov-printers {
  grid-column: span 8;
}

.ov-side {
  grid-column: span 4;
  display: flex;
  flex-direction: column;
  gap: 24px;
  min-width: 0;
}

.ov-span-12 {
  grid-column: span 12;
}

.ov-h2 {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font: 600 17px / 1.3 var(--m3d-font-title);
}

.ov-count {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-fill);
  color: var(--m3d-text);
  font: 600 13px / 1 var(--m3d-font-mono);
}

.ov-sub {
  color: var(--m3d-text-muted);
  font: 400 13px / 1 var(--m3d-font-sans);
}

.ov-muted {
  margin: 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.pr-head {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 104px 130px 72px;
  gap: 12px;
  padding: 0 0 6px;
  border-bottom: 1px solid var(--m3d-border);
  color: var(--m3d-text-muted);
  font: 500 12px / 1 var(--m3d-font-sans);
}

.pr-right {
  text-align: right;
}

.pr-list {
  display: flex;
  flex-direction: column;
}

.pr-row {
  position: relative;
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 104px 130px 72px;
  gap: 12px;
  align-items: center;
  min-height: 60px;
  padding: 8px 0;
  border-top: 1px solid var(--m3d-border);
  border-radius: var(--m3d-radius-sm);
}

.pr-row:first-child {
  border-top: 0;
}

.pr-row:hover {
  background: var(--m3d-hover);
}

.pr-thumb {
  position: relative;
  display: block;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  overflow: hidden;
  background: var(--m3d-surface-2);
  box-shadow: inset 0 0 0 1px var(--m3d-border);
}

.pr-thumb__img {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: 3px;
  object-fit: contain;
}

.pr-name-col {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.pr-name {
  color: var(--m3d-text);
  font: 600 14px / 1.3 var(--m3d-font-sans);
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pr-name::after {
  content: '';
  position: absolute;
  inset: 0;
}

.pr-sub {
  color: var(--m3d-text-muted);
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pr-state-col {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
}

.pr-name:focus-visible {
  outline: none;
}

.pr-name:focus-visible::after {
  border-radius: var(--m3d-radius-sm);
  box-shadow: 0 0 0 3px var(--m3d-focus-ring);
}

.pr-status {
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.pr-open {
  position: relative;
  z-index: 1;
  color: var(--m3d-accent-text);
  font: 600 12px / 1.3 var(--m3d-font-sans);
  text-decoration: none;
}

.pr-open:hover {
  text-decoration: underline;
}

.act-more {
  display: flex;
  justify-content: flex-start;
  padding-top: 8px;
  border-top: 1px solid var(--m3d-border);
}

.ov-skel {
  display: block;
  background: var(--m3d-surface-2);
  border-radius: var(--m3d-radius-sm);
  /* Skeletons appear only after 150 ms (E04 SPEC 2.8), so a fast answer never flashes one. */
  opacity: 0;
  animation: ov-skel-in 0s linear 150ms forwards;
}

.ov-skel--disc {
  width: 44px;
  height: 44px;
  border-radius: 50%;
}

.ov-skel--ring {
  width: 104px;
  height: 104px;
  border-radius: 50%;
}

.ov-skel--spool {
  width: 340px;
  max-width: 100%;
  aspect-ratio: 1;
  border-radius: 50%;
}

.ov-skel--bar {
  height: 12px;
  width: 100%;
}

.ov-skel--short {
  width: 60%;
}

.ov-skel-rows {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ov-skel-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.ov-skel-bars {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 8px;
}

@keyframes ov-skel-in {
  to { opacity: 1; }
}

.pr-conn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.pr-conn svg {
  flex: none;
  color: var(--m3d-accent-text);
}

.pr-lu {
  color: var(--m3d-text-muted);
  font: 400 11.5px / 16px var(--m3d-font-mono);
  text-align: right;
  white-space: nowrap;
}

.pr-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--m3d-border);
}

.pr-footer__meta {
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.pr-footer__link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--m3d-accent-text);
  font: 600 13px / 1 var(--m3d-font-sans);
  text-decoration: none;
}

.pr-footer__link:hover {
  text-decoration: underline;
}

.chk-body {
  display: flex;
  align-items: center;
  gap: 14px;
}

.chk-ring {
  flex: none;
}

.chk-ring__num {
  fill: var(--m3d-text);
  font: 600 15px / 1 var(--m3d-font-sans);
}

.chk-ring__lbl {
  fill: var(--m3d-text-muted);
  font: 500 7.5px / 1 var(--m3d-font-mono);
}

.chk-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.chk-kicker {
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.chk-next {
  color: var(--m3d-text);
  font: 600 14px / 1.3 var(--m3d-font-sans);
}

.chk-note {
  margin: 4px 0 0;
  max-width: 40ch;
  color: var(--m3d-text-muted);
  font-size: 13px;
  line-height: 1.4;
}

.chk-action {
  margin-top: auto;
}

.si-list {
  display: flex;
  flex-direction: column;
}

.si-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  border-top: 1px solid var(--m3d-border);
}

.si-row:first-child {
  border-top: 0;
  padding-top: 0;
}

.si-disc {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--m3d-surface-2);
  color: var(--m3d-text-muted);
}

.si-dev {
  color: var(--m3d-text);
  font-size: 14px;
}

.si-meta {
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.sp-chip {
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

.sp-opt {
  width: 100%;
  padding: 8px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--m3d-text);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.sp-opt:hover {
  background: var(--m3d-hover);
}

.sp-grid {
  display: grid;
  grid-template-columns: 360px 262px minmax(0, 1fr);
  gap: 22px;
  align-items: center;
}

.sp-svg-wrap {
  display: grid;
  place-items: center;
  border-radius: 50%;
  outline: none;
}

.sp-svg-wrap:focus-visible {
  box-shadow: 0 0 0 3px var(--m3d-focus-ring);
}

.sp-svg {
  max-width: 100%;
  height: auto;
  overflow: visible;
}

.sp-hub__big {
  fill: var(--m3d-text);
  font: 600 26px / 1 var(--m3d-font-sans);
}

.sp-hub__sub {
  fill: var(--m3d-text-muted);
  font: 400 10px / 1 var(--m3d-font-sans);
}

.sp-month {
  fill: var(--m3d-text-muted);
  font: 500 10px / 1 var(--m3d-font-mono);
}

.sp-detail {
  padding: 14px;
  border-radius: var(--m3d-radius-float);
  background: var(--m3d-surface-2);
  font-size: 13px;
}

.sp-empty-title {
  color: var(--m3d-text);
  font: 600 15px / 1.3 var(--m3d-font-sans);
}

.sp-empty-line {
  margin: 6px 0 0;
  color: var(--m3d-text-muted);
  line-height: 1.45;
}

.sp-eyebrow {
  color: var(--m3d-accent-text);
  font: 600 12px / 1 var(--m3d-font-sans);
}

.sp-date-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-top: 4px;
  font-size: 14px;
}

.sp-dur {
  color: var(--m3d-accent-text);
  font: 500 12.5px / 1 var(--m3d-font-mono);
}

.sp-plist {
  list-style: none;
  margin: 10px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sp-pitem {
  display: grid;
  grid-template-columns: 6px minmax(0, 1fr) auto;
  align-items: center;
  gap: 0 8px;
}

.sp-psub {
  grid-column: 2 / 4;
  color: var(--m3d-text-muted);
  font-size: 12px;
}

.sp-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--m3d-accent);
  flex: none;
}

.sp-pname {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}

.sp-ptime {
  color: var(--m3d-text-muted);
  font: 500 12px / 1 var(--m3d-font-mono);
}

.sp-stats {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px 20px;
}

.sp-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.sp-stats--three .sp-stat:last-child {
  grid-column: 1 / -1;
  flex-direction: row;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px;
}

.sp-stat b {
  color: var(--m3d-text);
  font: 600 24px / 1.15 var(--m3d-font-sans);
  letter-spacing: -0.01em;
}

.sp-stat b.sp-stat__name {
  font-size: 17px;
}

.sp-stat small {
  color: var(--m3d-text-muted);
  font: 500 14px / 1 var(--m3d-font-sans);
}

.sp-stat span {
  color: var(--m3d-text-muted);
  font-size: 12px;
}

.sp-legend {
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid var(--m3d-border);
  color: var(--m3d-text-muted);
  font-size: 12px;
  line-height: 1.45;
}

.sp-legend p {
  margin: 0 0 8px;
}

.sp-scale {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.sp-swatch {
  width: 12px;
  height: 12px;
  border-radius: 3px;
}

.act-list {
  display: flex;
  flex-direction: column;
}

.act-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  border-top: 1px solid var(--m3d-border);
}

.act-row:first-child {
  border-top: 0;
  padding-top: 0;
}

.act-icon {
  color: var(--m3d-text-muted);
}

.act-sentence {
  flex: 1 1 auto;
  color: var(--m3d-text);
  font-size: 14px;
}

.act-detail {
  width: 210px;
  color: var(--m3d-text-muted);
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.act-time {
  width: 84px;
  color: var(--m3d-text-muted);
  font: 500 12px / 1 var(--m3d-font-mono);
  text-align: right;
  white-space: nowrap;
}

@media (max-width: 1099px) {
  .ov-printers,
  .ov-side,
  .ov-span-12 {
    grid-column: 1 / -1;
  }

  /* Phone order (E04 SPEC 3.1): Printers, Security check-up, Printing activity,
     Recent sign-ins, Recent activity. The side column dissolves so its two
     cards can sit either side of the spool. */
  .ov-side {
    display: contents;
  }

  .ov-printers {
    order: 1;
  }

  .ov-checkup {
    order: 2;
  }

  .ov-spool {
    order: 3;
  }

  .ov-signins {
    order: 4;
  }

  .ov-activity {
    order: 5;
  }

  .ov-checkup,
  .ov-signins {
    grid-column: 1 / -1;
  }

  .sp-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 899px) {
  .pr-head {
    display: none;
  }

  .pr-row {
    grid-template-columns: 40px minmax(0, 1fr) auto;
    gap: 4px 12px;
  }

  .pr-thumb {
    width: 40px;
    height: 40px;
    grid-row: span 2;
  }

  .pr-conn {
    grid-column: 2;
  }

  .pr-lu {
    grid-column: 3;
  }

  .pr-footer {
    flex-wrap: wrap;
  }

  .act-row {
    flex-wrap: wrap;
    gap: 4px 10px;
  }

  .act-detail,
  .act-time {
    width: auto;
    text-align: left;
  }
}
</style>
