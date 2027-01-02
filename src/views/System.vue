<template>
  <div
    class="sys"
    :class="{ 'sys--phone': isMobileViewport }"
    data-tid="system-page"
  >
    <div class="sys__top">
      <p
        class="sys__summary"
        data-tid="system-summary"
      >
        {{ summary ? `${printerName} · ${summary}` : printerName }}
      </p>
    </div>

    <div
      class="sys__facts"
      data-tid="system-facts"
    >
      <div
        v-for="tile in factTiles"
        :key="tile.key"
        class="sys__fact"
        :data-fact="tile.key"
      >
        <b>{{ tile.value }}</b>
        <span>{{ tile.label }}<template v-if="tile.sub"> · {{ tile.sub }}</template></span>
      </div>
    </div>

    <div class="stiles">
      <section
        class="stile stile--12 sys__restart"
        data-tid="system-restart"
      >
        <header class="stile__head">
          <frame-icon name="refresh" />
          <h2>Restart or stop</h2>
        </header>
        <component
          :is="questionSheet ? 'v-bottom-sheet' : 'inline-question'"
          :value="!!question && questionUp"
          scrollable
          content-class="sys-question-sheet"
          @input="!$event && answerQuestion(false)"
        >
          <div
            v-if="question"
            ref="ask"
            class="sys__ask"
            :class="{ 'sys__ask--tall': !questionSheet && questionTall }"
            role="alertdialog"
            aria-labelledby="system-question-title"
            aria-describedby="system-question-text"
            data-tid="system-question"
          >
            <div
              v-if="questionSheet"
              class="sys__grip"
              aria-hidden="true"
              @click="answerQuestion(false)"
            />
            <h3 id="system-question-title">
              <frame-icon
                v-if="questionSheet"
                name="alert"
              />
              {{ question.title }}
            </h3>
            <p id="system-question-text">
              {{ question.text }}
            </p>
            <div class="sys__ask-acts">
              <button
                ref="safeAnswer"
                type="button"
                class="cbtn cbtn--sm"
                autofocus
                data-tid="system-question-no"
                @click="answerQuestion(false)"
              >
                {{ question.no }}
              </button>
              <button
                ref="yesButton"
                type="button"
                class="cbtn cbtn--sm"
                :class="{ 'cbtn--danger': question.danger, 'sys__yes--waits': !yesReady }"
                :aria-disabled="yesReady ? 'false' : 'true'"
                data-tid="system-question-yes"
                @pointerdown="onYesDown"
                @click="onYesClick"
                @keydown.enter="onYesKey"
                @keydown.space="onYesKey"
              >
                {{ question.yes }}
              </button>
            </div>
          </div>
        </component>
        <!-- Over the page, so that no row moves; it takes no press. -->
        <p
          v-if="checking"
          class="sys__asking"
          role="status"
          data-tid="system-checking"
        >
          {{ askingWords }}
        </p>
        <p
          v-if="askedForAnother"
          class="srow__s sys__refused sys__another"
          role="alert"
          data-tid="system-another-printer"
        >
          {{ anotherWords }}
        </p>
        <div class="slist">
          <div
            v-for="row in layout.main.concat(advancedOpen ? layout.advanced : [])"
            :key="row.id"
            class="sys__rrow"
            :class="{ 'sys__rrow--advanced': layout.advanced.includes(row) }"
            :data-row="row.id"
          >
            <div class="srow">
              <span
                class="srow__ico"
                :class="{ 'sys__ico--danger': row.danger }"
              ><frame-icon :name="rowIcon(row.id)" /></span>
              <div class="srow__text">
                <span class="srow__t">{{ row.title }}</span>
                <span class="srow__s">{{ row.line }}</span>
                <span
                  v-if="refusal(row.id)"
                  class="srow__s sys__refused"
                  :data-tid="`system-refused-${row.id}`"
                >{{ refusal(row.id) }}</span>
              </div>
              <span class="srow__act">
                <button
                  type="button"
                  class="cbtn cbtn--sm sys__row-btn"
                  :class="{ 'cbtn--danger': row.danger }"
                  :disabled="!!refusal(row.id) || rowBusy(row.id)"
                  :aria-label="row.title"
                  :data-tid="rowTid(row.id)"
                  @click="aimed($event) && runRow(row.id)"
                >
                  {{ row.button }}
                </button>
              </span>
            </div>
            <div
              v-if="runs[row.id]"
              class="sys__run"
              :class="`sys__run--${runs[row.id].phase}`"
              :data-tid="`system-run-${row.id}`"
              :data-phase="runs[row.id].phase"
              role="status"
            >
              <span class="sys__run-ico">
                <span
                  v-if="runs[row.id].phase === 'running' || runs[row.id].phase === 'cooling'"
                  class="sys__spin"
                />
                <frame-icon
                  v-else
                  :name="runs[row.id].phase === 'back' ? 'check' : 'alert'"
                  small
                />
              </span>
              <div class="srow__text">
                <span class="srow__t">{{ runs[row.id].title }}</span>
                <span class="srow__s">{{ runs[row.id].line }}</span>
                <span
                  v-if="runs[row.id].phase === 'cooling' && coolingFor"
                  class="srow__s"
                  data-tid="system-keep-open"
                >{{ keepOpenLine }}</span>
              </div>
              <span class="srow__act">
                <button
                  v-if="runs[row.id].phase === 'cooling'"
                  type="button"
                  class="cbtn cbtn--sm"
                  data-tid="system-keep-on"
                  data-stop-or-cool
                  @click="keepItOn"
                >
                  {{ keepItOnWords }}
                </button>
                <button
                  v-if="runs[row.id].phase === 'cooling' && !checksItself"
                  type="button"
                  class="cbtn cbtn--sm cbtn--danger"
                  data-tid="system-shutdown-now"
                  @click="aimed($event) && shutdownNow()"
                >
                  Shut down now
                </button>
                <router-link
                  v-if="runs[row.id].phase === 'failed' && (row.id === 'klipper' || row.id === 'boards')"
                  class="cbtn cbtn--sm"
                  :to="consoleTo"
                  data-tid="system-open-console"
                >
                  Open Console
                </router-link>
                <button
                  v-if="runs[row.id].phase === 'failed' && row.id === 'klipper'"
                  type="button"
                  class="cbtn cbtn--sm"
                  data-tid="system-try-boards"
                  @click="aimed($event) && runRow('boards')"
                >
                  Try boards too
                </button>
              </span>
            </div>
          </div>
          <button
            v-if="layout.advanced.length"
            type="button"
            class="srow sys__advanced"
            :aria-expanded="advancedOpen ? 'true' : 'false'"
            data-tid="system-restart-advanced"
            @click="advancedOpen = !advancedOpen"
          >
            <span class="srow__t">Advanced</span>
            <span class="srow__s">{{ advancedOpen ? 'Hide' : 'Restart only Klipper, the printer\'s firmware' }}</span>
          </button>
          <div
            v-if="offAt"
            class="srow sys__off"
            data-tid="system-off"
          >
            <span class="srow__ico"><frame-icon name="power" /></span>
            <div class="srow__text">
              <span class="srow__t">{{ printerName }} is off</span>
              <span class="srow__s">Shut down {{ offClock }}. Switch it on at the printer.</span>
            </div>
          </div>
        </div>
        <p class="stile__note">
          {{ restartNote }}
        </p>
      </section>

      <section
        class="stile stile--4"
        data-tid="system-host"
      >
        <header class="stile__head">
          <frame-icon name="chip" />
          <h2>Host</h2>
        </header>
        <dl class="slist sys__host">
          <div
            v-for="fact in hostFacts"
            :key="fact.label"
            class="srow"
          >
            <dt class="srow__text">
              {{ fact.label }}
            </dt>
            <dd class="srow__v">
              {{ fact.value }}
            </dd>
          </div>
        </dl>
      </section>

      <section
        id="networking"
        class="stile stile--12"
        data-tid="system-networking"
      >
        <header class="stile__head">
          <frame-icon name="wifi" />
          <h2>Networking information</h2>
        </header>
        <dl class="slist sys__host">
          <div
            v-for="fact in networkingFacts"
            :key="fact.key"
            class="srow"
          >
            <dt class="srow__text">
              {{ fact.label }}
            </dt>
            <dd class="srow__v">
              {{ fact.value }}
            </dd>
            <span class="srow__act">
              <button
                type="button"
                class="cbtn cbtn--sm"
                :data-tid="`system-networking-copy-${fact.key}`"
                @click="copyNetworking(fact)"
              >
                {{ copiedKey === fact.key ? 'Copied' : 'Copy' }}
              </button>
            </span>
          </div>
        </dl>
      </section>

      <section
        class="stile stile--4"
        data-tid="system-usage"
      >
        <header class="stile__head">
          <frame-icon name="pulse" />
          <h2>Load</h2>
          <span class="stile__aside">
            <tone-pill :tone="health.tone">{{ health.text }}</tone-pill>
          </span>
        </header>
        <div class="sys__bars">
          <div
            v-for="bar in bars"
            :key="bar.key"
            :data-bar="bar.key"
          >
            <div class="sys__bar-head">
              <span>{{ bar.label }}</span>
              <b>{{ bar.value }} <small v-if="bar.sub">{{ bar.sub }}</small></b>
            </div>
            <div
              class="sbar"
              role="meter"
              :aria-valuenow="Math.round(bar.share * 100)"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-label="bar.label"
            >
              <i :style="{ width: `${Math.round(bar.share * 100)}%` }" />
            </div>
          </div>
        </div>
      </section>

      <section
        class="stile stile--4"
        data-tid="system-boards"
      >
        <header class="stile__head">
          <frame-icon name="chip" />
          <h2>Boards</h2>
        </header>
        <p
          v-if="!boards.length"
          class="stile__note"
        >
          No control boards reported yet.
        </p>
        <div
          v-else
          class="slist"
        >
          <div
            v-for="mcu in boards"
            :key="mcu.name"
            class="srow"
            :data-tid="`system-mcu-${mcu.name}`"
          >
            <div class="srow__text">
              <span class="srow__t">{{ mcu.title }}</span>
              <span class="srow__s">{{ mcu.line }}</span>
            </div>
            <tone-pill :tone="mcu.tone">
              {{ mcu.status }}
            </tone-pill>
            <button
              type="button"
              class="cbtn cbtn--sm"
              :data-tid="`system-mcu-details-${mcu.name}`"
              @click="mcuOpen = mcu.raw"
            >
              Details
            </button>
          </div>
        </div>
      </section>

      <section
        class="stile stile--8"
        data-tid="system-power"
      >
        <header class="stile__head">
          <frame-icon name="settings" />
          <h2>Services</h2>
        </header>
        <div class="slist">
          <template v-for="service in services">
            <div
              :key="service.name"
              class="srow sys__service"
              :data-service="service.name"
            >
              <span class="srow__ico"><frame-icon :name="service.icon" /></span>
              <div class="srow__text">
                <span class="srow__t">{{ service.name }}</span>
                <span
                  v-if="service.line"
                  class="srow__s"
                >{{ service.line }}</span>
              </div>
              <tone-pill :tone="service.state.tone">
                {{ service.state.text }}
              </tone-pill>
              <span class="srow__act">
                <button
                  v-if="service.inactive"
                  type="button"
                  class="cbtn cbtn--sm sys__svc-btn"
                  :aria-label="`Start ${service.name}`"
                  :data-tid="`system-svc-start-${service.name}`"
                  @click="start(service.name)"
                >
                  <frame-icon
                    name="power"
                    small
                  />
                  Start
                </button>
                <v-menu
                  v-else
                  offset-y
                  left
                >
                  <template #activator="{ on, attrs }">
                    <button
                      type="button"
                      class="cbtn cbtn--sm sys__more"
                      :aria-label="`More for ${service.name}`"
                      :disabled="rowBusy(`svc-${service.name}`)"
                      :data-tid="`system-svc-menu-${service.name}`"
                      v-bind="attrs"
                      v-on="on"
                    >
                      <frame-icon
                        name="more"
                        small
                      />
                    </button>
                  </template>
                  <div
                    class="sys__menu"
                    role="menu"
                    :data-tid="`system-svc-items-${service.name}`"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      class="sys__menu-item"
                      :aria-label="`Restart ${service.name}`"
                      :data-tid="`system-svc-restart-${service.name}`"
                      @click="aimed($event) && restart(service.name)"
                    >
                      <frame-icon
                        name="refresh"
                        small
                      />
                      Restart
                    </button>
                    <button
                      v-if="service.log"
                      type="button"
                      role="menuitem"
                      class="sys__menu-item"
                      :data-tid="`system-svc-log-${service.name}`"
                      @click="downloadFile(service.log, '')"
                    >
                      <frame-icon
                        name="files"
                        small
                      />
                      Its log
                    </button>
                    <button
                      v-if="service.canStop"
                      type="button"
                      role="menuitem"
                      class="sys__menu-item sys__menu-item--danger"
                      :aria-label="`Stop ${service.name}`"
                      :data-tid="`system-svc-stop-${service.name}`"
                      @click="aimed($event) && stop(service.name)"
                    >
                      <frame-icon
                        name="x"
                        small
                      />
                      Stop…
                    </button>
                  </div>
                </v-menu>
              </span>
            </div>
            <div
              v-if="runs[svcKey(service.name)]"
              :key="`run-${service.name}`"
              class="sys__run"
              :class="`sys__run--${runs[svcKey(service.name)].phase}`"
              :data-tid="`system-run-${svcKey(service.name)}`"
              :data-phase="runs[svcKey(service.name)].phase"
              role="status"
            >
              <span class="sys__run-ico">
                <span
                  v-if="runs[svcKey(service.name)].phase === 'running' || runs[svcKey(service.name)].phase === 'cooling'"
                  class="sys__spin"
                />
                <frame-icon
                  v-else
                  :name="runs[svcKey(service.name)].phase === 'back' ? 'check' : 'alert'"
                  small
                />
              </span>
              <div class="srow__text">
                <span class="srow__t">{{ runs[svcKey(service.name)].title }}</span>
                <span class="srow__s">{{ runs[svcKey(service.name)].line }}</span>
              </div>
              <span class="srow__act">
                <button
                  v-if="runs[svcKey(service.name)].phase === 'cooling'"
                  type="button"
                  class="cbtn cbtn--sm cbtn--danger"
                  data-tid="system-shutdown-now"
                  @click="aimed($event) && shutdownNow()"
                >
                  Shut down now
                </button>
                <router-link
                  v-if="runs[svcKey(service.name)].phase === 'failed' && (service.name === 'klipper')"
                  class="cbtn cbtn--sm"
                  :to="consoleTo"
                  data-tid="system-open-console"
                >
                  Open Console
                </router-link>
                <button
                  v-if="runs[svcKey(service.name)].phase === 'failed' && svcKey(service.name) === 'klipper'"
                  type="button"
                  class="cbtn cbtn--sm"
                  data-tid="system-try-boards"
                  @click="aimed($event) && runRow('boards')"
                >
                  Try boards too
                </button>
              </span>
            </div>
          </template>
        </div>
      </section>

      <section
        class="stile stile--4"
        data-tid="system-logs"
      >
        <header class="stile__head">
          <frame-icon name="download" />
          <h2>Logs</h2>
        </header>
        <div class="slist">
          <div
            v-for="log in logs"
            :key="log"
            class="srow"
          >
            <span class="srow__ico"><frame-icon name="download" /></span>
            <div class="srow__text">
              <span class="srow__t">{{ log }}</span>
            </div>
            <button
              type="button"
              class="cbtn cbtn--sm"
              :data-tid="`system-log-${log}`"
              @click="downloadFile(log, '')"
            >
              Download
            </button>
          </div>
          <div class="srow">
            <span class="srow__ico"><frame-icon name="devices" /></span>
            <div class="srow__text">
              <span class="srow__t">Devices plugged in</span>
            </div>
            <button
              type="button"
              class="cbtn cbtn--sm"
              data-tid="system-devices"
              @click="devicesOpen = true"
            >
              Show
            </button>
          </div>
          <div
            v-if="canRollover"
            class="srow"
          >
            <span class="srow__ico"><frame-icon name="refresh" /></span>
            <div class="srow__text">
              <span class="srow__t">Start new log files</span>
            </div>
            <button
              type="button"
              class="cbtn cbtn--sm"
              data-tid="system-rollover"
              @click="rolloverOpen = true"
            >
              Start
            </button>
          </div>
        </div>
      </section>

      <section
        v-if="powerDevices.length"
        class="stile stile--4"
        data-tid="system-power-devices"
      >
        <header class="stile__head">
          <frame-icon name="bolt" />
          <h2>Power</h2>
        </header>
        <div class="slist">
          <div
            v-for="device in powerDevices"
            :key="device.device"
            class="srow"
          >
            <div class="srow__text">
              <span class="srow__t">{{ device.device }}</span>
              <span class="srow__s">{{ device.status }}</span>
            </div>
            <toggle-switch
              :value="device.status === 'on'"
              :label="device.device"
              :disabled="device.status === 'error' || device.status === 'init' || (printerPrinting && device.locked_while_printing)"
              @input="togglePower(device)"
            />
          </div>
        </div>
      </section>

      <section
        v-if="activity.length"
        class="stile"
        data-tid="system-activity"
      >
        <header class="stile__head">
          <frame-icon name="pulse" />
          <h2>Activity</h2>
          <span class="stile__aside stile__note">the last 10 minutes</span>
        </header>
        <div class="sys__tiles">
          <div
            v-for="tile in activity"
            :key="tile.key"
            class="sys__tile"
          >
            <span class="sys__tile-label">{{ tile.label }}</span>
            <b>{{ tile.value }}</b>
            <svg
              v-if="tile.path"
              viewBox="0 0 200 40"
              preserveAspectRatio="none"
              class="sys__spark"
              aria-hidden="true"
            >
              <path :d="tile.path" />
            </svg>
            <span class="sys__tile-sub">{{ tile.sub }}</span>
          </div>
        </div>
      </section>
    </div>

    <router-link
      :to="updatesTo"
      class="sys__updates-link"
      data-tid="system-updates-link"
    >
      <frame-icon name="download" />
      <span>Software versions and installing updates: <b>Updates</b>.</span>
      <span class="sys__updates-go">Updates ›</span>
    </router-link>

    <peripherals-dialog
      v-if="devicesOpen"
      v-model="devicesOpen"
    />
    <rollover-logs-dialog
      v-if="rolloverOpen"
      v-model="rolloverOpen"
    />
    <mcu-information-dialog
      v-if="mcuOpen"
      :value="!!mcuOpen"
      :mcu="mcuOpen"
      @input="!$event && (mcuOpen = null)"
    />
  </div>
</template>

<script lang="ts">
import type { FunctionalComponentOptions } from 'vue'
import { VBottomSheet } from 'vuetify/lib'
import { dropNumberPress } from '@/services/control/number-press'
import { closeOnStop } from '@/components/layout/close-on-stop'
import { Component, Mixins, Watch } from 'vue-property-decorator'
import type VueRouter from 'vue-router'
import type { NavigationGuardNext, Route } from 'vue-router'
import OverviewMixin from '@/mixins/overview'
import { entryAt } from '@/store/config/entry-at'
import ServicesMixin from '@/mixins/services'
import BrowserMixin from '@/mixins/browser'
import { SocketActions } from '@/api/socketActions'
import { EventBus } from '@/eventBus'
import type { Device } from '@/store/power/types'
import { heaterText, liveHeater } from '@/services/heater'
import type { MCU, Heater } from '@/store/printer/types'
import type { ServiceInfo, SystemInfo } from '@/store/server/types'
import { chartLines } from '@/services/overview/model'
import { fileSize } from '@/services/jobs/model'
import { diskUse, frequency, latest, loadBars, loadHealth, networkLines, osName, servicesLine, serviceState } from '@/services/system/model'
import ToggleSwitch from '@/components/control/ToggleSwitch.vue'
import TonePill from '@/components/printers/TonePill.vue'
import PeripheralsDialog from '@/components/common/PeripheralsDialog.vue'
import RolloverLogsDialog from '@/components/common/RolloverLogsDialog.vue'
import McuInformationDialog from '@/components/widgets/system/McuInformationDialog.vue'
import { cloudState } from '@/services/muon-cloud/state'
import { remoteRouteLabel } from '@/services/muon-ble/link'
import { hostOf } from '@/services/muon-cloud/directory'
import { routeLabel } from '@/services/connection/route-label'
import { wifiCurrentState } from '@/services/wifi/current'
import { scopedPath } from '@/router/printerPagePaths'
import { activeSlug, isActiveSlug } from '@/services/printer-pages'
import {
  awaitPrinter, awaitPrinterOver, keepUnsent, unsentLine, restartLayout, atPrinterLine, hostConnectionKey, syncHostRefusal, canStopService, clearHostOff, clock, hostPower, isRefusal, markHostOff, markHostRefused, needsCooling, printStopWarning, runningLine, serviceLog, shutdownHeatLine, takeAsked, took, yesInTime, ANOTHER_PRINTER, ASKED_TOO_LATE, ANSWER_TOO_LATE, UNKNOWN_PRINT_WARNING, YES_WAITS_MS, BUSY_WARNING, BUSY_COOLING_WARNING, HEATING_WARNING, UPDATE_LOOK_MS, UPDATE_STOPS_WARNING, YES_LASTS_MS, hotRestartLine, hotShutdownLine, notSaid, samePrint, within,
  type GoingOn, type PrintMark, type RestartLayout, type RestartRowId, type RowRun
} from '@/services/system/restart'
import { openKeyNow } from '@/services/system/lead'
import { Globals } from '@/globals'
import { printerNameParts } from '@/util/printer-name'
import {
  ASLEEP_AFTER_MS, COOLING_AGAIN_MS, LEAVE_STUCK_MS, NOT_BACK_AFTER_S, NOT_STARTED_AFTER_S, PRINT_STOPS_WITHIN_MS, PROOF_WITHIN_MS, RESTART_COMPONENT, RESTART_WORDS, askForRestart,
  askForShutdown, hostWay, namedOwner, startedSince,
  type HostWay
} from '@/services/system/printer-restart'
import { isTransportApiUrl } from '@/services/muon-cloud/origin'
import { updateWayOf } from '@/services/updates/route'
import { HOT_C } from '@/services/updates/policy'
import { heatOf } from '@/services/updates/after-print'
import { atWorkOf, hotNowOf, klipperHalted, klipperRestartAtRest, notReportingIn, printNowOf, printUnknownOf, silentIn } from '@/services/system/at-rest'
import { onStopPressed } from '@/services/print-start/interrupt'
import { klipperShutdowns } from '@/services/control/emergency-stop'
import { poll as readUpdateStatus, updateHold, updateWatch } from '@/services/updates/watch'
import { PRODUCT_FULL } from '@/services/suite/product-name'

/** An icon and a line for the services people know; any other has neither. */
function serviceLook (name: string): { icon: string, line: string } {
  const n = name.toLowerCase()
  if (n.includes('klipper')) return { icon: 'settings', line: 'Runs the printer' }
  if (n.includes('moonraker')) return { icon: 'cloud', line: `The API ${PRODUCT_FULL} talks to` }
  if (n.includes('crowsnest') || n.includes('webcam') || n.includes('camera')) return { icon: 'camera', line: 'Streams the camera' }
  if (n.includes('link') || n.includes('iroh')) return { icon: 'wifi', line: 'Remote access' }
  return { icon: 'code', line: '' }
}

// In the card the question remains a direct child, with no wrapper.
const InlineQuestion: FunctionalComponentOptions = {
  functional: true,
  render: (_, { children }) => children[0]
}

const watchedRouters = new WeakSet<object>()
/** How often the yes of an open question is looked at (KAN-15204). */
const YES_LOOK_MS = 100
/** Who hears that a page failed to load, while it waits to shut a printer down. */
let routeFailed: (() => void) | null = null

type Points = Array<Record<string, unknown> & { date: Date }>

/** What a press was meant for: the printer, the way to it, and that nobody has stopped it since. `wait`: the one it is to cut short. */
interface Meant { name: string, target: string, way: string, stops: number, shutdowns: number, wait: CoolingWait | null }

/** The printer a shut down waits for. `print`: the one that was told to stop for it, and whether it has been seen gone. `heatersTold`: to turn off; `heatersOff`: seen so. `updateSaid`: the person knows of the update being written. `looking`, `looked`: right before it goes. */
interface CoolingWait { target: string, name: string, shutdowns: number, print: PrintMark | null, gone: boolean, heatersTold: boolean, heatersOff: boolean, updateSaid: boolean, looking: boolean, looked: boolean }

/**
 * System (Settings), as tiles: the host, its load as four bars, the control
 * boards, services with a Restart on each row, the logs, Klipper's restart,
 * power devices, and how busy Klipper, Moonraker and each board have been.
 * Reboot and Shut down are red pills at the top and each asks to confirm.
 */
@Component({ components: { InlineQuestion, VBottomSheet, ToggleSwitch, TonePill, PeripheralsDialog, RolloverLogsDialog, McuInformationDialog } })
export default class System extends Mixins(OverviewMixin, ServicesMixin, BrowserMixin) {
  devicesOpen = false
  rolloverOpen = false
  mcuOpen: MCU | null = null
  /** Each restart's progress line, by row id or `svc-<name>`. */
  runs: Record<string, RowRun> = {}
  timers: Record<string, number> = {}
  unwatchNavigation: (() => void) | null = null
  leaveAsking = false
  /** When "Leave" was chosen, while the page has not gone yet; 0 otherwise. Nothing is sent meanwhile. */
  leaveChosenAt = 0
  leftFrom: Route | null = null
  lastLookAt = 0
  /** The printer a shut down went to, since the question about leaving was asked. */
  sentTo: string | null = null

  /** Chosen as the question opens and kept while it stands: a sheet on phones and tablets, else in the card. */
  questionSheet = false
  /** The sheet comes when what it was asked from, like the command search, has closed. */
  questionUp = false
  /** The press now on the yes of the sheet began before the yes took one. */
  yesEarly = false

  /** One question at a time. */
  question: { title: string, text: string, yes: string, no: string, danger: boolean } | null = null
  answerer: ((yes: boolean) => void) | null = null
  /** The printer that question is about, by which way it was reached, and the wait it is to cut short, if it is about one. */
  questionAbout: Meant = { name: '', target: '', way: '', stops: 0, shutdowns: 0, wait: null }
  /** A yes is on its way: the printer is asked whether it is heard. */
  checking = false
  /** The bars and the width as last measured. */
  barsNow = ''
  questionTall = false
  /** Where the middle of the yes was on the screen when it was drawn, or when it last made a press wait. */
  yesPlace: { x: number, y: number } | null = null
  /** When the yes last moved. Apart from shownAt: a second row still answers "answer the question first" meanwhile. */
  yesMovedAt = -Infinity
  /** The yes has stood still, and its question been there, for the whole wait: it takes a press, and looks it. */
  yesReady = false
  /** The yes is looked at while its question stands; 0 when it is not. */
  yesLookTimer = 0
  /** The page was hidden at the last look. */
  yesAway = false
  readonly askingWords = 'Asking the printer…'
  /** A restart asked for another printer arrived here. Said until the next press on a row. */
  askedForAnother = false
  /** What it says there: another printer, or a request that came too late. */
  anotherWords = ANOTHER_PRINTER
  /** When the yes was taken, by the wall clock. */
  yesOnWall = 0
  /** The page is gone; what it still waits for must send nothing. */
  closed = false
  /** When that question appeared, by the clock a press is stamped with. */
  shownAt = 0
  /** When the rows last moved, by the same clock. */
  movedAt = -Infinity
  /** The page looks at its question every second; when it last did. */
  questionTimer = 0
  questionLookAt = 0
  /** When the last yes was pressed, by the same clock; 0 when what is being done asked nothing. */
  yesAt = 0

  beforeDestroy () {
    this.closed = true
    // Left by hand, or taken down for another printer or with this one lost: a question never goes without a word.
    this.callOffQuestion(this.questionAbout.way !== this.way
      ? RESTART_WORDS.notSent(this.questionAbout.name, this.printerName)
      : this.socketConnected ? RESTART_WORDS.pageClosed : RESTART_WORDS.unreachable(this.questionAbout.name))
    this.stopPressOff?.()
    this.unwatchNavigation?.()
    window.removeEventListener('beforeunload', this.onBeforeUnload)
    this.sayWaitLost()
    this.watchYesOften(false)
    Object.keys(this.timers).forEach(key => this.untrack(key))
  }

  /**
   * The printer as a question names it. One with no name of its own yet is "this printer": the product's name, shown for
   * want of one, is not its name. The page's header and its other lines keep the name they always had.
   */
  get questionName (): string {
    const shown = (this.$store.getters['config/getDisplayName'] as string | undefined) ?? ''
    return (shown !== Globals.PRODUCT_NAME && printerNameParts(shown).name) || 'this printer'
  }

  /** Asked for in the command palette: this page asks, by its own rule and in its own words. */
  get askedElsewhere () {
    return hostPower.asked
  }

  @Watch('askedElsewhere', { immediate: true })
  onAskedElsewhere () {
    const id = takeAsked(isActiveSlug, Date.now(), openKeyNow(this.$store?.state?.config?.apiUrl))
    if (!id) return
    if (id === 'another' || id === 'late') {
      this.anotherWords = id === 'late' ? ASKED_TOO_LATE : ANOTHER_PRINTER
      this.askedForAnother = true
      return
    }
    if (id === 'klipper' || id === 'boards') this.advancedOpen = true
    this.$nextTick(() => this.runRow(id, true))
  }

  /** Moonraker reports the disk's use with a folder's listing; the G-code folder's is cheap. */
  mounted () {
    this.watchNavigation(this.$router)
    this.endWaitsOnStop()
    // As the printer picker's sheet does: nothing stands between a stop and its Try again.
    closeOnStop(() => !!this.question && this.questionSheet, () => this.answerQuestion(false))
    window.addEventListener('beforeunload', this.onBeforeUnload)
    if (!(this.$store.getters['files/getUsage'] as { total?: number } | undefined)?.total) {
      SocketActions.serverFilesGetDirectory('gcodes', 'gcodes')
    }
  }

  get systemInfo (): SystemInfo | null {
    return this.$store.getters['server/getSystemInfo'] as SystemInfo | null
  }

  get canControlHost (): boolean {
    return this.systemInfo?.virtualization?.virt_type !== 'container'
  }

  get canRollover (): boolean {
    return this.$store.getters['server/getIsMinApiVersion']('1.0.5') as boolean
  }

  // -- power and services -------------------------------------------------------

  get powerDevices (): Device[] {
    if (!this.$store.getters['server/componentSupport']('power')) return []
    return (this.$store.getters['power/getDevices'] as Device[]) ?? []
  }

  get services () {
    return ((this.$store.getters['server/getServices'] as ServiceInfo[]) ?? [])
      .filter(s => s.name !== 'klipper_mcu')
      .map(s => ({
        name: s.name,
        state: serviceState(s.active_state, s.sub_state),
        inactive: s.active_state === 'inactive',
        log: serviceLog(s.name),
        canStop: canStopService(s.name, this.away),
        ...serviceLook(s.name)
      }))
  }

  /** The line under the title: the printer's name, then whether its services run. */
  get summary (): string {
    return servicesLine(this.services)
  }

  logs = ['klippy.log', 'moonraker.log']

  /** Which printer is open, by which way: it stays when another page is opened. */
  get way (): string {
    return JSON.stringify([this.$store.state.config?.apiUrl, cloudState.activePrinterId ?? ''])
  }

  /** The same, with the page's own address: what a question on this page is about. */
  get target (): string {
    return JSON.stringify([this.way, this.$route?.params?.printer ?? ''])
  }

  /** The open printer's name in addresses, whatever way it is reached: that can change while it restarts. */
  get openSlug (): string | null {
    return activeSlug()
  }

  shownFor: string | null = null

  /** Nothing of the last printer's goes on here: not its progress, and not a shut down that waits for it to cool. */
  @Watch('openSlug', { immediate: true })
  onOpenPrinter (slug: string | null) {
    if (!slug) return
    if (!this.stillOpen(this.shownFor)) {
      this.askedForAnother = false
      this.callOffQuestion(RESTART_WORDS.notSent(this.questionAbout.name, this.printerName))
      if (this.coolingFor && this.timers.shutdown) this.warn(this.unsentWords(this.coolingFor, RESTART_WORDS.notSent(this.coolingFor.name, this.printerName)))
      this.coolingFor = null
      Object.keys(this.timers).forEach(key => this.untrack(key))
      this.runs = {}
    }
    this.shownFor = slug
    // Said before the printer was opened again: nobody may go on believing that it switches itself off.
    const line = this.runs.shutdown ? null : unsentLine(isActiveSlug)
    if (line) this.$set(this.runs, 'shutdown', { phase: 'failed', title: RESTART_WORDS.notOff, line, startedAt: Date.now() })
  }

  /** Whether this is still the printer that was open; one that is just out of reach is. */
  stillOpen (slug: string | null): boolean {
    return !slug || !this.openSlug || isActiveSlug(slug)
  }

  /** A yes belongs to the connection its question was asked over. With that lost it is answered with no, and said. */
  @Watch('socketConnected')
  onSocketConnected (connected: boolean) {
    const { name, target } = this.questionAbout
    if (!connected) this.callOffQuestion(target === this.target ? RESTART_WORDS.unreachable(name) : RESTART_WORDS.notSent(name, this.printerName))
  }

  /** The page takes the question away, not the person: never without a word. */
  callOffQuestion (words: string) {
    if (!this.question) return
    this.answerQuestion(false)
    this.sayUnsent(words)
  }

  /** Why the yes to the last question sends nothing. Not in the words "nothing was sent" where the wait has sent something. */
  sayUnsent (words: string) {
    const { wait } = this.questionAbout
    this.warn(wait ? this.unsentWords(wait, words) : words)
  }

  /**
   * A yes counts only for the printer that was asked about: another one may have been opened under the question. Everything
   * that ends every question is looked at here. `stopped`: the words when Klipper has stopped meanwhile.
   */
  async ask (text: string, title: string, button: string, danger = true, cancel?: string, stopped = RESTART_WORDS.hasStopped): Promise<boolean> {
    if (this.checking) return false
    if (this.question) {
      this.sayQuestionStands()
      return false
    }
    this.questionAbout = this.meantNow()
    this.yesAt = 0
    this.lookForUpdate()
    if (!(await this.inlineQuestion(text, { title, buttonTrueText: button, danger, ...(cancel ? { buttonFalseText: cancel } : {}) }))) return false
    return this.stillMeant(stopped)
  }

  /** What a press now is meant for. */
  meantNow (): Meant {
    return { name: this.printerName, target: this.target, way: this.way, stops: this.stopCount, shutdowns: klipperShutdowns(), wait: this.askingNow ? this.coolingFor : null }
  }

  /**
   * From the yes to the sending. The printer has to answer on this line first, within the 3 s that a yes lasts: what is
   * written into a dead line can arrive when that comes back, long after. What ends a yes is looked at after that answer.
   */
  async stillMeant (stopped = RESTART_WORDS.hasStopped): Promise<boolean> {
    const { name, target, stops, shutdowns, wait } = this.questionAbout
    // By the wall clock as well: the press clock can stand still while a phone sleeps.
    const since = this.yesAt ? this.yesOnWall : Date.now()
    this.checking = true
    const heard = await this.lookOnceMore(this.yesAt || undefined)
    this.checking = false
    // A page that is gone reads nothing any more, so it can't tell which printer is open.
    if (this.closed) this.sayUnsent(RESTART_WORDS.pageClosed)
    // A stop pressed while the question was open: its yes is no longer meant.
    else if (stops !== this.stopCount) this.warn(wait ? RESTART_WORDS.stopped(name) : RESTART_WORDS.stoppedNotSent)
    // The same for a stop from anywhere else.
    else if (shutdowns !== klipperShutdowns()) this.warn(stopped(name))
    else if (target !== this.target) this.sayUnsent(RESTART_WORDS.notSent(name, this.printerName))
    else if (!heard || this.silent()) this.sayUnsent(RESTART_WORDS.unreachable(name))
    else if (Date.now() - since > YES_LASTS_MS) this.warn(ANSWER_TOO_LATE)
    else return !this.tooLate()
    return false
  }

  /** Whether the printer is heard within 3 s of the press. What it says of an update being written is read anew meanwhile. */
  async lookOnceMore (pressedAt = performance.now()): Promise<boolean> {
    const left = Math.max(0, pressedAt + YES_LASTS_MS - performance.now())
    const [heard] = await Promise.all([
      within(this.lineAnswers(), left, false),
      within<unknown>(this.lookForUpdate(), Math.min(left, UPDATE_LOOK_MS), undefined)
    ])
    return heard
  }

  async lineAnswers (): Promise<boolean> {
    return await SocketActions.serverAnswers() !== undefined
  }

  /** Asks, then looks again: `said` is what the question says is going on. What it did not say calls it off. */
  async askSaid (said: GoingOn, text: string, title: string, button: string, cancel?: string, stopped?: (name: string) => string): Promise<boolean> {
    return await this.ask(text, title, button, true, cancel, stopped) && this.asSaid(said)
  }

  /** A press that asks nothing, on a printer at rest: the same look before anything goes out. */
  async unasked (): Promise<boolean> {
    if (this.checking) return false
    this.questionAbout = this.meantNow()
    this.yesAt = 0
    const said = this.goingOn()
    return await this.stillMeant() && this.asSaid(said)
  }

  asSaid (said: GoingOn): boolean {
    const why = notSaid(said, this.goingOn())
    if (why) this.warn({ unseen: RESTART_WORDS.unseenNow, otherPrint: RESTART_WORDS.otherPrint, started: RESTART_WORDS.startedSomething }[why])
    return !why
  }

  /** One question at a time: said, and brought into view. The second press of a double press is not told so. */
  sayQuestionStands () {
    if (performance.now() - this.shownAt < YES_WAITS_MS) return
    EventBus.bus.$emit('flashMessage', { text: RESTART_WORDS.questionStands, type: 'primary', open: true, timeout: 5000 })
    this.showQuestion()
  }

  /** The safe answer gets the focus; then the whole question is brought into view. */
  showQuestion () {
    const focus = () => (this.$refs.safeAnswer as HTMLButtonElement | undefined)?.focus({ preventScroll: true })
    if (this.questionSheet) {
      this.measureQuestion()
      this.$nextTick(focus)
    } else {
      focus()
      this.intoView(this.$refs.ask as HTMLElement | undefined)
    }
    this.lookAtYes()
  }

  /** Something lies over a part of the yes that can be seen. */
  yesCovered (button: HTMLElement, box: DOMRect) {
    const panel = (this.$refs.ask as HTMLElement).getBoundingClientRect()
    const top = Math.max(box.top, panel.top) + 6
    const bottom = Math.min(box.bottom, panel.bottom) - 6
    if (bottom < top) return false
    return [box.left + 12, (box.left + box.right) / 2, box.right - 12].some(x => [top, bottom].some(y => {
      const on = document.elementFromPoint?.(x, y)
      return !!on && !button.contains(on)
    }))
  }

  /**
   * The yes takes nothing for a moment after it has moved on the screen, whatever moved it: the browser hiding its own
   * toolbar slides the answers to where a tap meant for something else was on its way. Its middle is compared, so that
   * the look of a press is not a move.
   */
  lookAtYes () {
    const button = this.$refs.yesButton as HTMLElement | undefined
    const box = this.question ? button?.getBoundingClientRect?.() : undefined
    if (!box) return
    // Even the last few pixels of the slide count, and so does all the time something lies over it, like a menu or a
    // prompt: the press that closes that is followed by none on the yes. The wait starts when it is still and free.
    if (this.questionSheet && button && (this.yesCovered(button, box) ||
        button.closest('.bottom-sheet-transition-enter-active, .dialog-bottom-transition-enter-active'))) {
      this.yesPlace = null
      this.yesMovedAt = performance.now()
      this.yesReady = false
      return
    }
    if (this.questionSheet && !this.yesPlace) this.yesMovedAt = performance.now()
    const view = window.visualViewport
    const at = { x: box.left + box.width / 2 - (view?.offsetLeft ?? 0), y: box.top + box.height / 2 - (view?.offsetTop ?? 0) }
    // Against where it was when the wait last started, not at the last look: small steps add up.
    const was = this.yesPlace
    if (was && Math.abs(at.x - was.x) <= 4 && Math.abs(at.y - was.y) <= 4) return
    this.yesPlace = at
    if (was) {
      this.yesMovedAt = performance.now()
      // It looks not ready from the moment the move is dated, not first at the next look.
      this.yesReady = false
    }
  }

  /** Whatever can move the yes without this page doing it. */
  watchTheYes (on: boolean) {
    const way = on ? 'addEventListener' : 'removeEventListener'
    window[way]('scroll', this.lookAtYes, true)
    window.visualViewport?.[way]('resize', this.lookAtYes)
    window.visualViewport?.[way]('scroll', this.lookAtYes)
  }

  /**
   * While a question stands, its yes is looked at every YES_LOOK_MS, and only then. The rows drawn around a question move
   * it without a scroll or a resize, and a move seen first at the press lost a person's first yes (KAN-15204). So a move is
   * dated when it happens, and a yes that has stood still for the wait takes the first press. One getBoundingClientRect a
   * look, nothing written to the page.
   */
  watchYesOften (on: boolean) {
    window.clearInterval(this.yesLookTimer)
    this.yesLookTimer = 0
    this.yesAway = false
    this.yesReady = false
    if (on) this.yesLookTimer = window.setInterval(this.lookAtYesNow, YES_LOOK_MS)
  }

  /** One look. A hidden page is not looked at; back in view, the yes is taken where it is, and waits again. */
  lookAtYesNow () {
    if (!this.question) return
    if (document.hidden) {
      this.yesAway = true
      this.yesReady = false
      return
    }
    if (this.yesAway) {
      this.yesAway = false
      this.yesPlace = null
      this.lookAtYes()
      this.yesMovedAt = performance.now()
    } else {
      this.lookAtYes()
    }
    this.yesReady = this.yesWaited(performance.now())
  }

  /** At `at`, the question has been there and its yes has stood still for the whole wait. */
  yesWaited (at: number): boolean {
    return at - Math.max(this.shownAt, this.yesMovedAt) >= YES_WAITS_MS
  }

  /**
   * Scrolls all of `el` between the top bar and the tab bar; taller than that, its start. Without an animation: it is
   * there at once, also where motion is reduced. Focusing a button is not enough: WebKit leaves it under the tab bar.
   */
  intoView (el?: HTMLElement | null) {
    if (!el?.scrollIntoView) return
    const tall = this.fitBetweenBars(el)
    const was = el.getBoundingClientRect?.().top
    el.scrollIntoView({ block: tall ? 'start' : 'nearest', behavior: 'instant' as ScrollBehavior })
    // Scrolled, so something else lies under a finger now: a yes and the rows take no press for a moment.
    if (was === undefined || el.getBoundingClientRect().top !== was) this.shownAt = this.movedAt = performance.now()
  }

  /** Tells `el` how much of the window the two bars take. Whether it is taller than what is left between them. */
  fitBetweenBars (el: HTMLElement): boolean {
    const height = window.innerHeight
    const top = Math.max(0, document.querySelector('.app-header')?.getBoundingClientRect().bottom ?? 0)
    const tabs = document.querySelector('.app-tab-bar__tabs')?.getBoundingClientRect()
    const bottom = tabs?.height ? height - tabs.top : 0
    el.style.scrollMarginTop = `${top + 8}px`
    el.style.scrollMarginBottom = `${bottom + 8}px`
    // Reserve the measured tabs below the sheet, or below the sticky answers in the card.
    const surface = this.questionSheet ? el.closest<HTMLElement>('.sys-question-sheet') ?? el : el
    surface.style.setProperty('--sys-bar', `${bottom}px`)
    this.barsNow = `${top} ${bottom} ${window.innerWidth}`
    const tall = el.offsetHeight > height - top - bottom - 16
    if (el === this.$refs.ask) this.questionTall = tall
    return tall
  }

  /** The window changed or the phone was turned under a question. The bars are drawn anew a moment later. */
  onWindowResized () {
    this.measureQuestion()
    this.lookAtYes()
    window.clearTimeout(this.timers.resized)
    this.timers.resized = window.setTimeout(() => this.measureQuestion(), 300)
  }

  measureQuestion () {
    const ask = this.$refs.ask as HTMLElement | undefined
    if (!this.question || !ask?.style) return
    const before = this.barsNow
    const tall = this.questionTall
    this.fitBetweenBars(ask)
    // The answers may lie elsewhere now.
    if (this.barsNow !== before) this.shownAt = this.movedAt = performance.now()
    if (this.questionTall !== tall) this.yesMovedAt = performance.now()
  }

  /** Puts the question into the page; the safe answer has the focus. */
  inlineQuestion (text: string, options: { title: string, buttonTrueText: string, buttonFalseText?: string, danger?: boolean }): Promise<boolean> {
    return new Promise(resolve => {
      // While it cools for a shut down the question stays in the card: nothing may lie over "Keep it on".
      this.questionSheet = !this.cooling && (!!this.isMobileViewport || !!window.matchMedia?.('(any-pointer: coarse) and (max-width: 1024px)').matches)
      this.question = { title: options.title, text, yes: options.buttonTrueText, no: options.buttonFalseText ?? 'Cancel', danger: !!options.danger }
      this.answerer = resolve
      this.shownAt = performance.now()
      window.addEventListener('keydown', this.onQuestionKey)
      window.addEventListener('resize', this.onWindowResized)
      this.yesPlace = null
      this.yesMovedAt = -Infinity
      this.watchTheYes(true)
      this.watchYesOften(true)
      this.questionLookAt = Date.now()
      this.questionTimer = window.setInterval(this.questionSlept, 1000)
      this.questionUp = !this.questionSheet
      const { question } = this
      const show = () => this.$nextTick(() => {
        if (this.question !== question) return
        this.shownAt = performance.now()
        this.showQuestion()
      })
      if (this.questionUp) show()
      else {
        // Never over a search or another question: a stop may be in reach there, and only there.
        const up = () => {
          if (this.question !== question) return
          if (document.querySelector('.v-dialog__content--active')) {
            window.setTimeout(up, 100)
            return
          }
          this.questionUp = true
          show()
        }
        window.setTimeout(up, 50)
      }
    })
  }

  get cooling () { return Object.values(this.runs).some(run => run?.phase === 'cooling') }

  onYesDown (press: PointerEvent) {
    if (!this.questionSheet) return
    this.lookAtYes()
    this.yesEarly = !this.yesWaited(this.pressTime(press))
  }

  onYesClick (press: MouseEvent) {
    const early = this.yesEarly && press.detail > 0
    this.yesEarly = false
    if (!early) this.answerQuestion(true, press)
  }

  /** A gap between two looks means the page stood still: what it holds may be from before. The question goes, as a wait does (endIfAsleep). */
  questionSlept (): boolean {
    if (this.question && Date.now() - this.questionLookAt > ASLEEP_AFTER_MS) {
      this.callOffQuestion(this.isMobileUserAgent ? RESTART_WORDS.pageSlept : RESTART_WORDS.pageHidden)
      return true
    }
    this.questionLookAt = Date.now()
    return false
  }

  /** When it was pressed, not when a busy page got to it. */
  pressTime (press?: { timeStamp: number }): number {
    const now = performance.now()
    return press && press.timeStamp > 0 && press.timeStamp <= now ? press.timeStamp : now
  }

  /** Everything that moves the rows: a question, their lines, Advanced. Not the temperature that a line counts down. */
  get rowsNow (): string {
    const rows = this.layout.main.concat(this.advancedOpen ? this.layout.advanced : [])
    return JSON.stringify([
      this.question && [this.question.title, this.question.text],
      rows.map(row => [row.id, this.refusal(row.id)]),
      Object.keys(this.runs).map(key => [key, this.runs[key].phase, this.runs[key].line]),
      !!this.offAt,
      this.askedForAnother
    ])
  }

  @Watch('rowsNow')
  onRowsMoved () {
    this.movedAt = performance.now()
  }

  /**
   * A finger presses what was there when it set out. For as long as the yes takes nothing after it appears, no button that
   * restarts, shuts down or stops takes a press after the rows have moved: another one may lie there now. "Keep it on" takes
   * it at once: it changes nothing at the printer.
   */
  aimed (press: { timeStamp: number }): boolean {
    return this.pressTime(press) - this.movedAt >= YES_WAITS_MS
  }

  answerQuestion (yes: boolean, press?: { timeStamp: number }) {
    // The sheet lives outside the route that normally blocks a stale page's controls.
    if (yes && this.questionSheet && this.$el.closest('.muon-stale')) {
      return this.callOffQuestion(RESTART_WORDS.unreachable(this.questionAbout.name))
    }
    // A phone that wakes can press before the page has looked.
    if (yes && this.questionSlept()) return
    // It may have moved since the last look. A page back in view since the last look takes its fresh look now, and waits.
    if (yes && this.yesAway) this.lookAtYesNow()
    else if (yes) this.lookAtYes()
    const pressedAt = this.pressTime(press)
    // The yes can appear where the finger already is. A press that is too old to count goes on: that is said (tooLate).
    if (yes && (this.yesAway || !this.yesWaited(pressedAt)) && yesInTime(pressedAt)) {
      // Not silent: it looks not ready until the wait is over (KAN-15204).
      this.yesReady = false
      return
    }
    if (yes) {
      this.yesAt = pressedAt
      this.yesOnWall = Date.now()
    }
    // The second press of a double one, on an answer or beside the sheet, does nothing to the page that lay under it.
    if (this.questionSheet && this.question && !this.closed) dropNumberPress(new DOMRect(0, 0, window.innerWidth, window.innerHeight))
    const answer = this.answerer
    this.answerer = null
    this.question = null
    window.clearInterval(this.questionTimer)
    window.removeEventListener('keydown', this.onQuestionKey)
    window.removeEventListener('resize', this.onWindowResized)
    this.watchTheYes(false)
    this.watchYesOften(false)
    answer?.(yes)
  }

  /** A key that is held down is never a yes. */
  onYesKey (event: KeyboardEvent) {
    if (event.repeat) event.preventDefault()
  }

  /** Esc is the safe answer, wherever the focus is. */
  onQuestionKey (event: KeyboardEvent) {
    if (this.questionSheet || event.key !== 'Escape') return
    event.preventDefault()
    this.answerQuestion(false)
  }

  /** A yes that could not be acted on in time is not acted on later. */
  tooLate (): boolean {
    if (!this.yesAt || yesInTime(this.yesAt)) return false
    this.warn(ANSWER_TOO_LATE)
    return true
  }

  /** Nothing arrives from the printer any more, and the connection isn't given up yet: what is sent now may get there much later. */
  silent (): boolean {
    return silentIn(this.$store.state)
  }

  /** The last look before something goes out: the yes is fresh, and the printer is heard. */
  mayGo (): boolean {
    if (this.tooLate()) return false
    if (this.socketConnected && !this.silent()) return true
    this.warn(RESTART_WORDS.unreachable(this.printerName))
    return false
  }

  warn (text: string) {
    EventBus.bus.$emit('flashMessage', { text, type: 'warning', open: true, timeout: 15000 })
  }

  /** The printer a wait for a cooling hot end was asked for. */
  coolingFor: CoolingWait | null = null
  /** "Shut down now" is being asked about: nothing goes off by itself meanwhile. */
  askingNow = false

  /**
   * Why a wait ended with the printer still on. Once the print was told to stop, or the heaters to turn off, "nothing was
   * sent" is not true. Whether the print has stopped is only known when it was seen (`gone`), or when another one is on.
   */
  unsentWords (bound: CoolingWait, words: string, gone = bound.gone): string {
    if (bound.print) return gone ? RESTART_WORDS.cancelledNotOff(bound.name) : RESTART_WORDS.cancelUnseen(bound.name)
    return bound.heatersTold ? RESTART_WORDS.heatersToldNotOff(bound.name) : words
  }

  /** A print is on that the wait was not told to stop. */
  otherPrintOn (bound: CoolingWait): boolean {
    return this.printNow() && (!bound.print || bound.gone || !samePrint(bound.print, this.printMark()))
  }

  /** Why that wait can't go on: it goes only to that printer, by that way, while it answers. Null when it can. */
  coolingEnds (bound: CoolingWait): string | null {
    if (bound.target !== this.target) return this.unsentWords(bound, RESTART_WORDS.wayChanged(bound.name))
    // Klipper stopped, whoever or whatever stopped it: nothing goes off later without being asked for again. A stop pressed
    // in another tab that never reached the printer is not heard here; that tab says itself that it isn't confirmed.
    if (bound.shutdowns !== klipperShutdowns()) return this.shutdownAsking ? RESTART_WORDS.askedAlready(bound.name) : RESTART_WORDS.hasStoppedNotOff(bound.name)
    return this.socketConnected ? null : this.unsentWords(bound, RESTART_WORDS.unreachable(bound.name))
  }

  // -- restart or stop ------------------------------------------------------------

  /** This page reaches the printer through Muon link, from away. */
  get away (): boolean {
    return !!cloudState.activePrinterId
  }

  advancedOpen = false

  get layout (): RestartLayout {
    return restartLayout(this.canControlHost)
  }

  get restartNote (): string {
    return RESTART_WORDS.note
  }

  /** Requests go through muon-link: Bluetooth, the relay, or the encrypted route on this network. */
  get viaLink (): boolean {
    return isTransportApiUrl(this.$store.state.config?.apiUrl)
  }

  /** The printer checks itself before it restarts or switches off, and says why not (KAN-13065). */
  get checksItself (): boolean {
    return this.$store.getters['server/componentSupport'](RESTART_COMPONENT) as boolean
  }

  /** The printer has named this very session as its owner's. */
  ownerHere = false

  get hostWay (): HostWay {
    return hostWay(this.checksItself, this.viaLink, this.ownerHere)
  }

  /** Which connection this is. Another one, or a new one, is asked again. */
  get hostConnection (): string | null {
    if (!this.socketConnected || !this.viaLink) return null
    return `${this.target}|${this.checksItself}`
  }

  @Watch('hostConnection', { immediate: true })
  async onHostConnection (connection: string | null) {
    this.ownerHere = false
    if (!connection || this.checksItself) return
    const owner = await namedOwner(this.$httpClient)
    if (this.hostConnection === connection) this.ownerHere = owner
  }

  get updatesTo (): string {
    return `${scopedPath('/settings', activeSlug())}#versions`
  }

  get consoleTo (): string {
    return scopedPath('/console', activeSlug())
  }

  get offAt (): number | null {
    return this.socketConnected ? null : hostPower.offAt
  }

  get offClock (): string {
    return this.offAt ? clock(this.offAt) : ''
  }

  get hotendTemp (): number | null {
    const heater = ((this.$store.getters['printer/getHeaters'] as Heater[]) ?? []).find(h => h.name === 'extruder')
    return typeof heater?.temperature === 'number' ? heater.temperature : null
  }

  rowIcon (id: RestartRowId): string {
    return id === 'shutdown' ? 'power' : id === 'boards' ? 'chip' : 'refresh'
  }

  rowTid (id: RestartRowId): string {
    return { klipper: 'system-restart-klipper', boards: 'system-firmware-restart', computer: 'system-reboot', shutdown: 'system-shutdown' }[id]
  }

  get keepOpenLine (): string {
    return this.coolingFor ? RESTART_WORDS.keepOpen(this.coolingFor.name) : ''
  }

  get keepItOnWords (): string {
    return RESTART_WORDS.keepItOn
  }

  /** Klipper is running something, a print or not: the rule updates use. Only a Klipper that is ready says so. */
  get atWork (): boolean {
    return atWorkOf(this.klippyReady, this.printerState, this.$store.state?.printer?.printer)
  }

  /** A heater is on or still hot, by the same rule. */
  get hotNow (): boolean {
    return hotNowOf(this.klippyReady, this.$store.getters['printer/getHeaters'] as Heater[])
  }

  /** The printer doesn't report by itself yet: what is held is a first picture, or from before. */
  get notReporting (): boolean {
    return notReportingIn(this.$store.state)
  }

  /** The printer doesn't say how hot it is. */
  get heatUnknown (): boolean {
    return this.notReporting || heatOf(this.$store.state.printer?.printer) === 'unknown'
  }

  /** Its temperature or what it is doing isn't known. Not known is never "at rest" (KAN-13065). */
  get unknownNow (): boolean {
    return !this.klippyReady || !this.$store.state.printer?.printer?.print_stats?.state || this.heatUnknown
  }

  /** For a printer that doesn't check this itself: what the update watch already knows. */
  get updateHeld (): 'installing' | 'trial' | null {
    return this.hostWay === 'tell' ? updateHold(this.openSlug ?? '') : null
  }

  /** The same for every printer: what the question to shut down says. */
  get updateNow (): 'installing' | 'trial' | null {
    return updateHold(this.openSlug ?? '')
  }

  /** An update is being written to the printer now, whichever way it is restarted. */
  get updateWriting (): boolean {
    return this.updateNow === 'installing'
  }

  /** At rest the watch looks once a minute. A question asks it to look now; a printer that has refused that is left alone. */
  async lookForUpdate (): Promise<void> {
    if (!updateWatch.problem || updateWatch.problem.kind === 'no-answer') await readUpdateStatus()
  }

  /** What calls off a restart or shut down altogether: the way. A print does not, it is asked about. */
  wayRefusal (): string | null {
    if (this.hostWay === 'not-here' || this.hostRefusedHere) return atPrinterLine(updateWayOf(this.$store.state.config.apiUrl))
    return null
  }

  /** It isn't known whether a print is on the printer. */
  get printUnknown (): boolean {
    return printUnknownOf(this.klippyReady, !!this.klippyFailure, this.notReporting, this.$store.state?.printer?.printer)
  }

  /** A print is known to be running or paused. A halted Klipper's page still holds one; it runs no more. */
  printNow (): boolean {
    return printNowOf(!!this.klippyReady, !!this.printUnknown, !!(this.printerPrinting || this.printerPaused))
  }

  /** A print would be lost, or might be: the question says so. */
  printAtStake (): boolean {
    return this.printNow() || !!this.printUnknown
  }

  printMark (): PrintMark {
    const ran = this.$store.state?.printer?.printer?.print_stats?.total_duration
    return { file: this.printFile(), ran: typeof ran === 'number' ? ran : null, at: performance.now() }
  }

  /** What goes on at the printer now, as far as a question speaks of it. */
  goingOn (): GoingOn {
    const heatUnknown = !this.klippyReady || !!this.heatUnknown
    const heaters = (this.$store.getters['printer/getHeaters'] as Heater[]) ?? []
    return {
      print: this.printNow(),
      printUnknown: !!this.printUnknown,
      mark: this.printMark(),
      busy: !!this.atWork,
      hot: needsCooling(this.nozzleNow()),
      heating: !heatUnknown && heaters.some(h => (h.target ?? 0) > 0),
      heatUnknown
    }
  }

  printFile (): string | null {
    return this.$store.state?.printer?.printer?.print_stats?.filename || null
  }

  /** Only the way and an update being installed refuse. A print, heat and being busy are asked about. */
  refusal (id: RestartRowId): string | null {
    if (id !== 'computer' && id !== 'shutdown') return null
    const blocked = this.wayRefusal()
    if (blocked) return blocked
    return id === 'computer' && this.updateHeld === 'installing' ? RESTART_WORDS.updating : null
  }

  /** The nozzle's temperature, when what is held is a reading of it. */
  nozzleNow (): number | null {
    return !this.klippyReady || this.heatUnknown || this.$store.state?.printer?.printer?.readingsStale ? null : this.hotendTemp
  }

  /** What the nozzle is set to, when that is known. */
  nozzleTarget (): number | null {
    if (this.nozzleNow() === null) return null
    return ((this.$store.getters['printer/getHeaters'] as Heater[]) ?? []).find(h => h.name === 'extruder')?.target ?? null
  }

  /** The way this page reaches the printer, and which printer: a refusal is kept for that pair. */
  get connectionKey (): string {
    return hostConnectionKey(this.$store.state.config.apiUrl, cloudState.activePrinterId, remoteRouteLabel(cloudState.activePrinterId))
  }

  /** The route changed (Bluetooth to Muon3D, or another printer): a refusal on the old one is forgotten. */
  @Watch('connectionKey', { immediate: true })
  onConnectionKey (key: string) {
    syncHostRefusal(key)
  }

  /** The printer said no to a restart or shut down over this connection: say where it can be done. */
  get hostRefusedHere (): boolean {
    return hostPower.refusedOn === this.connectionKey
  }

  /** Over Bluetooth, Muon3D or WebTransport the printer decides who may restart its computer. Its refusal ends the progress line and says where. */
  onHostRefused (id: 'computer' | 'shutdown', error: { code?: number }) {
    if (!isRefusal(error) || !this.viaLink) return
    markHostRefused(this.connectionKey)
    this.ownerHere = false
    this.untrack(id)
    this.$delete(this.runs, id)
    clearHostOff()
    awaitPrinterOver()
  }

  svcKey (name: string): string {
    return `svc-${name}`
  }

  rowBusy (key: string): boolean {
    const phase = this.runs[key]?.phase
    return phase === 'running' || phase === 'cooling'
  }

  /** The one question where a print would stop, or might: what is lost, then `more`. */
  async confirmPrintStop (what: string, button = 'Stop print and restart', more = '', stopped?: (name: string) => string): Promise<boolean> {
    const said = this.goingOn()
    const unknown = said.printUnknown
    const paused = !unknown && !!this.printerPaused
    const progress = this.$store.getters['printer/getPrintProgress'] as number | undefined
    const words = unknown ? UNKNOWN_PRINT_WARNING : printStopWarning(said.mark.file, typeof progress === 'number' ? progress : null)
    const title = unknown ? `${what}?` : paused ? `${what} while a print is paused?` : `${what} during the print?`
    const keep = unknown ? 'Not now' : paused ? 'Keep the print' : 'Keep printing'
    return this.askSaid(said, [words, more].filter(Boolean).join(' '), title, button, keep, stopped)
  }

  /** Before a Klipper restart. A heat that was read at the question and can't be at the yes calls it off, as for the other two. */
  async confirmKlipperRestart (what: string, always = false): Promise<boolean> {
    const seen = !this.goingOn().heatUnknown
    if (!(await this.askKlipperRestart(what, always))) return false
    if (!seen || !this.goingOn().heatUnknown) return true
    this.warn(RESTART_WORDS.unseenNow)
    return false
  }

  /** Asks when a print would stop, or when the printer is busy or heating; otherwise only when it is to ask `always`. */
  async askKlipperRestart (what: string, always: boolean): Promise<boolean> {
    const fan = hotRestartLine(this.nozzleNow(), 'Klipper', this.nozzleTarget())
    if (this.printAtStake()) return this.confirmPrintStop(`${what} on ${this.questionName}`, undefined, fan)
    if (klipperRestartAtRest({ printAtStake: false, atWork: this.atWork, hotNow: this.hotNow })) return !always ? this.unasked() : this.askSaid(this.goingOn(), RESTART_WORDS.klipperReloads, `${what} on ${this.questionName}?`, 'Restart')
    // This question speaks of both, whichever of them it is.
    const said = { ...this.goingOn(), busy: true, heating: true }
    return this.askSaid(said, [RESTART_WORDS.busyKlipper, fan].filter(Boolean).join(' '), `${what} on ${this.questionName}?`, 'Restart')
  }

  get klippyFailure (): string | null {
    const state = ((this.$store.state.server.info?.klippy_state as string | undefined) ?? '').toLowerCase()
    if (!klipperHalted(state)) return null
    return (this.$store.getters['printer/getKlippyStateMessage'] as string) || `Klipper reports ${state}.`
  }

  /** `always`: pressed somewhere else, so it asks here even where the row itself would not. */
  async runRow (id: RestartRowId, always = false) {
    this.askedForAnother = false
    if (this.checking || this.refusal(id) || this.rowBusy(id)) return
    if (this.question) return this.sayQuestionStands()
    this.yesAt = 0
    if (id === 'klipper' || id === 'boards') {
      const what = id === 'klipper' ? 'Restart Klipper' : 'Restart Klipper and the boards'
      if (!(await this.confirmKlipperRestart(what, always)) || !this.mayGo()) return
      if (id === 'klipper') {
        if (this.klippyConnected) this.restartKlippy()
        else this.serviceRestartKlipper()
      } else {
        this.firmwareRestartKlippy()
      }
      const subject = id === 'klipper' ? 'Klipper' : 'Klipper and the boards'
      this.track(id, {
        running: `Restarting ${subject}…`,
        back: `${subject} ${id === 'klipper' ? 'is' : 'are'} back`,
        failed: `${subject} didn't come back`,
        eta: id === 'klipper' ? 10 : 20,
        isUp: () => this.socketConnected && this.klippyReady,
        failure: () => this.klippyFailure
      })
    } else if (id === 'computer') {
      await this.restartPrinter()
    } else {
      await this.shutDown()
    }
  }

  /** KAN-13065: the printer decides whether it restarts now, and says why not. An older one is told, as before. */
  async restartPrinter (): Promise<void> {
    const trial = this.updateHeld === 'trial'
    const title = `Restart ${this.questionName}?`
    const said = this.goingOn()
    const askedAboutPrint = this.printAtStake()
    // Where its heat or state is not seen, the person is told.
    const unseen = this.unknownNow
    const more = [
      hotRestartLine(this.nozzleNow(), 'the printer', this.nozzleTarget()),
      !askedAboutPrint && said.busy ? BUSY_WARNING : '',
      !askedAboutPrint && said.heating ? HEATING_WARNING : '',
      unseen ? `${RESTART_WORDS.unseen} Restart anyway?` : ''
    ].filter(Boolean).map(line => ` ${line}`).join('')
    // Klipper stopped while the question was open: that yes was given before it.
    const stopped = RESTART_WORDS.hasStoppedNotRestarted
    if (!(await (askedAboutPrint
      ? this.confirmPrintStop(`Restart ${this.questionName}`, 'Stop print and restart', (trial ? `${RESTART_WORDS.onTrial(this.questionName)} ` : '') + RESTART_WORDS.confirm + more, stopped)
      : trial
        ? this.askSaid(said, RESTART_WORDS.onTrial(this.questionName) + more, title, 'Restart', 'Not now', stopped)
        : this.askSaid(said, RESTART_WORDS.confirm + more, title, 'Restart', undefined, stopped)))) return
    if (this.updateHeld === 'installing') return this.warn(RESTART_WORDS.updating)
    if (this.refusal('computer') || this.rowBusy('computer')) return
    if (!unseen && this.hostWay !== 'ask' && this.unknownNow) return this.warn(RESTART_WORDS.unseenNow)
    // It went on trial under the question: that is asked first.
    if (!trial && (this.updateHeld as string | null) === 'trial') return this.restartPrinter()
    if (!this.mayGo()) return
    // One or the other: a shut down that still waited would switch off the printer that is to come back.
    this.endWait(RESTART_WORDS.restartInstead)
    const say = (phase: RowRun['phase'], title: string, line: string) => {
      this.$set(this.runs, 'computer', { phase, title, line, startedAt: Date.now() })
    }
    const askedAt = Date.now()
    if (this.hostWay === 'ask') {
      const slug = this.openSlug
      say('running', RESTART_WORDS.asking, '')
      const answer = await askForRestart(this.viaLink, this.$httpClient)
      if (!this.stillOpen(slug)) return
      if (answer.kind === 'refused') return say('failed', RESTART_WORDS.refused, answer.message)
      if (answer.kind === 'silent') return say('failed', RESTART_WORDS.noAnswer, RESTART_WORDS.noAnswerLine)
    } else {
      this.hostReboot(error => this.onHostRefused('computer', error))
    }
    this.track('computer', {
      running: RESTART_WORDS.running,
      runningLine: RESTART_WORDS.runningLine,
      back: RESTART_WORDS.back,
      failed: RESTART_WORDS.notBack,
      failedLine: RESTART_WORDS.notBackLine,
      eta: 120,
      timeout: NOT_BACK_AFTER_S,
      needsDown: true,
      notStarted: { after: NOT_STARTED_AFTER_S, title: RESTART_WORDS.notStarted, line: RESTART_WORDS.notStartedLine },
      isUp: () => this.socketConnected,
      proof: () => startedSince(askedAt, this.$httpClient)
    })
  }

  /** The hot end and the heaters as the printer reports them now; null when that can't be read. */
  heatNow (): { hot: boolean, heating: boolean } | null {
    const temp = this.hotendTemp
    if (!this.socketConnected || this.silent() || !this.klippyReady || temp === null || this.heatUnknown) return null
    const heaters = (this.$store.getters['printer/getHeaters'] as Heater[]) ?? []
    return { hot: needsCooling(temp), heating: heaters.some(h => (h.target ?? 0) > 0) }
  }

  /** Display only. Keep the shutdown decision and fan limits independent of the label. */
  shutdownHeatWords (): string {
    const heaters = (this.$store.getters['printer/getHeaters'] as Heater[]) ?? []
    const nozzle = heaters.find(h => h.name === 'extruder')
    if (!nozzle) return RESTART_WORDS.heatersUnseen
    const reading = liveHeater(this.$store, 'extruder', nozzle)
    const warnings = this.heaterWarnings(heaters)
    if (warnings && !needsCooling(reading.temperature)) return warnings
    return [shutdownHeatLine(reading.temperature), warnings].filter(Boolean).join(' ')
  }

  async shutDown (): Promise<void> {
    // With Klipper down or the connection new, what is held is no reading.
    const temp = !this.klippyReady || this.$store.state?.printer?.printer?.readingsStale ? null : this.hotendTemp
    const unseen = this.unknownNow
    const said = this.goingOn()
    const askedAboutPrint = this.printAtStake()
    const busy = !askedAboutPrint && said.busy
    const updating = this.updateWriting
    const trial = this.updateNow === 'trial'
    // Hot and busy: the question says that it waits, so it does, even if it has cooled by the time of the yes.
    const heatThen = this.heatNow()
    const saidItWaits = busy && (needsCooling(temp) || !!heatThen?.heating)
    // Said before the yes: a phone that is put away would end the wait.
    const waits = said.print || !!heatThen?.hot || !!heatThen?.heating
    const text = [
      'It stays off until someone switches it off and on at the printer. Nobody can turn it on from here.',
      updating ? UPDATE_STOPS_WARNING : trial ? RESTART_WORDS.onTrialOff(this.questionName) : '',
      this.shutdownHeatWords(),
      busy ? (saidItWaits ? BUSY_COOLING_WARNING : BUSY_WARNING) : '',
      waits ? RESTART_WORDS.keepOpen(this.questionName) : '',
      unseen ? `${RESTART_WORDS.unseen} Shut down anyway?` : ''
    ].filter(Boolean).join(' ')
    const stopped = RESTART_WORDS.hasStoppedNotOff
    if (!(await (askedAboutPrint
      ? this.confirmPrintStop(`Shut down ${this.questionName}`, 'Stop print and shut down', text, stopped)
      : this.askSaid(said, text, `Shut down ${this.questionName}?`, 'Shut down', undefined, stopped)))) return
    if (this.refusal('shutdown')) return
    // An update began, or went on trial, since it was asked: it asks again, and says so.
    if ((this.updateWriting && !updating) || (!trial && (this.updateNow as string | null) === 'trial')) return this.shutDown()
    if (this.tooLate()) return
    // The print the yes was to stop, if it is still there: cancelled as Control's own Cancel does it.
    const cancelled = askedAboutPrint && this.socketConnected && this.printNow() ? this.printMark() : null
    if (cancelled) {
      SocketActions.printerPrintCancel()
      this.addConsoleEntry('CANCEL_PRINT')
    }
    // Read again after the yes: it may have been heated while the question was open.
    const heat = this.heatNow()
    // After a cancel it always waits: the printer is finishing that print.
    if (!cancelled && !heat) {
      // Never a dead end: the printer that checks itself is asked, and an older one goes on the person's word.
      if (this.socketConnected && this.checksItself) return this.shutdownAsked(false)
      if (this.socketConnected && unseen && !needsCooling(temp)) return this.switchOff()
      return this.sayShutdown('failed', RESTART_WORDS.notOff, RESTART_WORDS.unreadable(this.printerName))
    }
    if (!cancelled && heat && !heat.hot && !heat.heating && !(saidItWaits && this.atWork)) return this.switchOff()

    // Hot: heaters off, the hotend fan cools it, then the computer powers off.
    const heatersTold = !!heat?.heating
    if (heatersTold) this.sendGcode('TURN_OFF_HEATERS')
    const startedAt = Date.now()
    const bound: CoolingWait = { target: this.target, name: this.printerName, shutdowns: klipperShutdowns(), print: cancelled, gone: false, heatersTold, heatersOff: false, updateSaid: updating, looking: false, looked: false }
    const cooling = () => {
      if (this.endIfAsleep()) return
      this.lastLookAt = Date.now()
      // It would go to whatever is open now, or nowhere that can be checked.
      const why = this.coolingEnds(bound)
      if (why) {
        this.coolingFor = null
        this.untrack('shutdown')
        this.sayShutdown('failed', RESTART_WORDS.notOff, why)
        if (!this.shutdownAsking) keepUnsent(this.shownFor, why)
        this.waitEndedUnderQuestion(why)
        return
      }
      // Nothing is sent while the question about leaving is open, nor once "Leave" was chosen.
      if (this.leaveAsking) return
      if (this.leaveChosenAt) {
        if (Date.now() - this.leaveChosenAt <= LEAVE_STUCK_MS) return
        // The page never went and nothing said why: the wait ends, unsent.
        this.coolingFor = null
        this.untrack('shutdown')
        return this.sayShutdown('failed', RESTART_WORDS.notOff, RESTART_WORDS.choseLeave(bound.name))
      }
      const read = this.heatNow()
      const hot = !!read?.hot
      // The cancelled print may show for a moment yet, and not for ever. Any other print calls the shut down off.
      const printing = this.printNow()
      const other = this.otherPrintOn(bound)
      if (!printing && !this.printUnknown) bound.gone = true
      // Asked about switching off now, the person may still say yes to that.
      // Once they were off, somebody has set one since: they are at the printer, and want it on.
      const heated = !!read?.heating && bound.heatersOff
      if (read && !read.heating && !printing) bound.heatersOff = true
      const goesOn = printing && !this.askingNow && !this.silent() && Date.now() - startedAt > PRINT_STOPS_WITHIN_MS
      const blocked = this.wayRefusal() ?? (other ? this.unsentWords(bound, RESTART_WORDS.otherPrint, true) : goesOn ? RESTART_WORDS.notStopping : null) ??
        // An update that began since was not part of what was asked.
        (this.updateWriting && !bound.updateSaid && !bound.looking ? RESTART_WORDS.updateStarted(bound.name) : heated ? RESTART_WORDS.heatedAgain(bound.name) : null)
      if (blocked) {
        this.untrack('shutdown')
        this.coolingFor = null
        this.sayShutdown('failed', RESTART_WORDS.notOff, this.shutdownAsking ? RESTART_WORDS.askedAlready(bound.name) : blocked)
        this.waitEndedUnderQuestion(blocked)
        return
      }
      // Cool, but running something: it waits. Turning the heaters off can itself show as that for a moment.
      const ready = read && !hot && !read.heating && !this.atWork && !printing
      // Nothing is sent while a question stands: it may be the one that ends this. The row goes on showing how it is.
      if (ready && !this.question && !this.checking) {
        if (this.checksItself && this.askedLately()) return
        if (!bound.looked) this.lookThenGo(bound, cooling)
        else if (this.checksItself) this.shutdownWhenCool()
        else this.switchOff()
        return
      }
      this.$set(this.runs, 'shutdown', {
        phase: 'cooling',
        title: hot ? `Cooling the hotend: ${Math.round(this.hotendTemp ?? 0)} °C` : 'Waiting',
        line: !read
          ? RESTART_WORDS.coolingUnreadable(bound.name)
          : hot ? `It shuts down at ${HOT_C} °C. The fan is cooling it.` : read.heating ? RESTART_WORDS.coolingHeaterLine : ready ? RESTART_WORDS.coolingAskLine : RESTART_WORDS.coolingBusyLine,
        startedAt
      })
    }
    this.untrack('shutdown')
    keepUnsent(null, '')
    this.coolingFor = bound
    this.leaveChosenAt = 0
    this.lastLookAt = Date.now()
    cooling()
    if (this.runs.shutdown) {
      this.timers.shutdown = window.setInterval(cooling, 1000)
      this.showWait(bound)
    }
  }

  /** The waiting row's two buttons come into view too: not under a finger that has just pressed the yes. */
  showWait (bound: CoolingWait) {
    this.timers.shutdownShow = window.setTimeout(() => {
      if (this.coolingFor !== bound || this.question) return
      this.intoView(this.$el?.querySelector<HTMLElement>('.sys__restart [data-tid="system-run-shutdown"]'))
    }, Math.max(0, this.yesAt + YES_WAITS_MS - performance.now()))
  }

  /**
   * Right before a wait sends: the printer has to be heard, and an update that is being written by now is asked about. Then
   * `goOn` looks at everything once more and sends in the same moment. Not heard: the wait goes on, and tries again.
   */
  async lookThenGo (bound: CoolingWait, goOn: () => void) {
    if (bound.looking) return
    bound.looking = true
    const heard = await this.lookOnceMore()
    if (heard && !this.closed && this.coolingFor === bound && !this.question && !this.checking && await this.updateAgreed(bound)) {
      bound.looked = true
      goOn()
      bound.looked = false
    }
    bound.looking = false
  }

  /** An update that is being written and was not spoken of: asked about right before the printer goes off. Without a yes the wait ends. */
  async updateAgreed (bound: CoolingWait): Promise<boolean> {
    if (!this.updateWriting || bound.updateSaid) return true
    let yes = false
    this.askingNow = bound.updateSaid = true
    try {
      yes = await this.ask(UPDATE_STOPS_WARNING, `Shut down ${bound.name}?`, 'Shut down', true, RESTART_WORDS.keepItOn, RESTART_WORDS.hasStoppedNotOff)
    } finally {
      this.askingNow = false
      bound.updateSaid = yes
    }
    if (this.coolingFor !== bound) return false
    if (!yes) this.endWait(RESTART_WORDS.updateStarted)
    return yes
  }

  /** "Shut down now?" goes with the wait it was about, in the same words as its row. */
  waitEndedUnderQuestion (words: string) {
    if (!this.askingNow || !this.question) return
    this.answerQuestion(false)
    this.warn(words)
  }

  /** The person ends the wait: the printer stays on. One that was asked already may be going off all the same. */
  endWait (words: (name: string) => string) {
    const waiting = this.coolingFor
    if (!waiting) return
    this.coolingFor = null
    this.untrack('shutdown')
    this.sayShutdown('failed', RESTART_WORDS.notOff, (this.shutdownAsking ? RESTART_WORDS.askedAlready : words)(waiting.name))
  }

  keepItOn () {
    this.askedForAnother = false
    if (this.askingNow) this.answerQuestion(false)
    this.endWait(RESTART_WORDS.calledOff)
  }

  /** The printer whose shut down this page is still waiting to send; it is lost with the page. */
  waitingName (): string | null {
    return this.coolingFor && this.runs.shutdown?.phase === 'cooling' ? this.coolingFor.name : null
  }

  /** The page goes while it waits: one message for what became of the shut down, unless leaving was just chosen. */
  sayWaitLost () {
    const name = this.waitingName()
    if (!name) return
    const changed = this.coolingFor?.target !== this.target
    if (!changed && this.shutdownAsking) return this.warn(RESTART_WORDS.askedAlready(name))
    if (!changed && this.leaveChosenAt) return
    const words = changed && this.coolingFor ? this.unsentWords(this.coolingFor, RESTART_WORDS.notSent(name, this.printerName)) : RESTART_WORDS.leftPage(name)
    this.warn(words)
    if (!this.shutdownAsking) keepUnsent(this.shownFor, words)
  }

  /** A gap between two looks means the page slept: what it reads may be from before. The wait ends, unsent. */
  endIfAsleep (): boolean {
    const name = this.coolingFor?.name
    if (!name || Date.now() - this.lastLookAt <= ASLEEP_AFTER_MS) return false
    this.coolingFor = null
    this.untrack('shutdown')
    // A computer doesn't sleep a page: its browser holds it back while it is not looked at.
    const words = this.isMobileUserAgent ? RESTART_WORDS.slept(name) : RESTART_WORDS.backgrounded(name)
    this.sayShutdown('failed', RESTART_WORDS.notOff, words)
    keepUnsent(this.shownFor, words)
    this.warn(words)
    return true
  }

  onBeforeUnload (event: BeforeUnloadEvent) {
    const name = this.waitingName()
    if (!name) return
    event.preventDefault()
    event.returnValue = RESTART_WORDS.keepOpen(name)
  }

  /** Guards of the router's, not of the route: this page is drawn inside Settings. */
  watchNavigation (router: VueRouter) {
    const leave = router.beforeEach(this.onLeave) as () => void
    const after = router.afterEach(this.onNavigated) as unknown as () => void
    routeFailed = this.onNavigationFailed
    // There is no taking an error handler off again: one for each router, told who listens now.
    if (!watchedRouters.has(router)) {
      watchedRouters.add(router)
      router.onError(() => routeFailed?.())
    }
    this.unwatchNavigation = () => {
      leave?.()
      after?.()
      if (routeFailed === this.onNavigationFailed) routeFailed = null
    }
  }

  /** Whether going from one to the other keeps this page; a change of the address's query alone does. */
  samePage (to: Route, from: Route): boolean {
    return to.name === from.name && to.hash === from.hash && to.params.printer === from.params.printer
  }

  /** It ended on this page after all: the wait goes on. */
  onNavigated (to: Route) {
    if (this.leftFrom && this.samePage(to, this.leftFrom)) this.leaveChosenAt = 0
  }

  onNavigationFailed () {
    this.leaveChosenAt = 0
  }

  /** What the heaters are set to now, for the question about leaving. */
  heatWords (): string {
    const heaters = (this.$store.getters['printer/getHeaters'] as Heater[]) ?? []
    if (!heaters.length) return RESTART_WORDS.heatersUnseen
    return this.heaterWarnings(heaters) || (this.heatNow() ? RESTART_WORDS.heatersOff : RESTART_WORDS.heatersUnseen)
  }

  heaterWarnings (heaters: Heater[]): string {
    return heaters.map(h => {
      const r = liveHeater(this.$store, h.key || h.name, h)
      const name = h.prettyName ?? h.name
      if (r.status === 'off') return ''
      if (r.status !== 'unknown' && r.target) return RESTART_WORDS.heaterSet(name, Math.round(r.target))
      return `${name} ${heaterText(this, r, 0).text}.`
    }).filter(Boolean).join(' ')
  }

  async onLeave (to: Route, from: Route, next: NavigationGuardNext) {
    const name = this.waitingName()
    if (!name || this.samePage(to, from)) return next()
    // One question at a time: another way out is not taken while it is open.
    if (this.leaveAsking) return next(false)
    this.leaveAsking = true
    this.leaveChosenAt = 0
    this.leftFrom = from
    this.sentTo = null
    const question = this.shutdownAsking ? RESTART_WORDS.leaveAsked(name) : RESTART_WORDS.leaveCancels(name, this.heatWords())
    let leave = false
    try {
      leave = !!(await this.$confirm(question, { title: 'Leave this page?', buttonTrueText: 'Leave', buttonFalseText: 'Keep waiting', danger: true }))
    } finally {
      this.leaveAsking = false
    }
    if (!leave) return next(false)
    // The wait ends with the page, not here: if the navigation does not happen, it goes on.
    if (this.sentTo) this.warn(RESTART_WORDS.alreadySent(this.sentTo))
    else this.leaveChosenAt = Date.now()
    next()
  }

  /** Why a wait can't be cut short: it is over, another print is on, or the heat can't be read. */
  nowEnds (bound: CoolingWait): string | null {
    return this.coolingEnds(bound) ??
      (this.otherPrintOn(bound) ? this.unsentWords(bound, RESTART_WORDS.otherPrint, true) : null) ??
      (this.heatNow() ? null : this.unsentWords(bound, RESTART_WORDS.unreadable(bound.name)))
  }

  /** A busy or hot printer is asked about once more, never refused: it was said to finish first, and to cool. */
  async shutdownNow () {
    this.askedForAnother = false
    const bound = this.coolingFor
    if (!bound || this.checking || this.endIfAsleep()) return
    this.leaveChosenAt = 0
    let why = this.nowEnds(bound)
    if (!why) {
      if (this.question) return this.sayQuestionStands()
      let yes = false
      this.askingNow = true
      const said = this.goingOn()
      // The wait holds the name it was asked under; this page's own printer is named as every question here names it.
      const name = bound.target === this.target ? this.questionName : bound.name
      const text = [said.busy ? BUSY_WARNING : '', said.heating ? HEATING_WARNING : '', hotShutdownLine(this.nozzleNow(), this.nozzleTarget())].filter(Boolean).join(' ')
      try {
        yes = this.atWork || needsCooling(this.nozzleNow())
          ? await this.askSaid(said, text, `Shut down ${name} now?`, 'Shut down now', 'Keep waiting', RESTART_WORDS.hasStoppedNotOff)
          : await this.unasked()
      } finally {
        this.askingNow = false
      }
      // The wait may have ended under the question; its row has said why.
      if (!yes || this.coolingFor !== bound || this.endIfAsleep() || !(await this.updateAgreed(bound))) return
      why = this.nowEnds(bound)
    }
    if (!why) return this.switchOff()
    this.coolingFor = null
    this.untrack('shutdown')
    this.sayShutdown('failed', RESTART_WORDS.notOff, why)
  }

  /** The sending itself, in the same moment as the last look of whoever calls it. */
  async switchOff () {
    this.coolingFor = null
    this.untrack('shutdown')
    this.$delete(this.runs, 'shutdown')
    if (this.checksItself) return this.shutdownAsked(false)
    // A heater may have been set again during the wait; this printer does not check for itself.
    this.sendGcode('TURN_OFF_HEATERS')
    this.sentTo = this.printerName
    this.hostShutdown(error => this.onHostRefused('shutdown', error))
    // An older printer gives no answer to this, so it is never shown as done.
    this.sayShutdown('failed', RESTART_WORDS.sentOff, RESTART_WORDS.sentOffLine(this.printerName))
  }

  /** Counts the presses on the emergency stop: a yes given before one is not acted on. */
  stopCount = 0
  stopPressOff: (() => void) | null = null

  /** Every press on the stop, however it ends, ends a shut down that waits: nothing goes off by itself afterwards. */
  endWaitsOnStop () {
    this.stopPressOff = onStopPressed(() => this.onStopPressedHere())
  }

  onStopPressedHere () {
    this.stopCount++
    const waiting = this.coolingFor
    if (!waiting) return
    this.coolingFor = null
    this.untrack('shutdown')
    // Asked already and not answered: it may be going off all the same.
    this.sayShutdown('failed', RESTART_WORDS.notOff, this.shutdownAsking ? RESTART_WORDS.askedAlready(waiting.name) : RESTART_WORDS.stopped(waiting.name))
  }

  sayShutdown (phase: RowRun['phase'], title: string, line: string) {
    keepUnsent(null, '')
    this.$set(this.runs, 'shutdown', { phase, title, line, startedAt: Date.now() })
  }

  shutdownAskedAt = 0
  shutdownAsking = false

  askedLately (): boolean {
    return this.shutdownAsking || Date.now() - this.shutdownAskedAt < COOLING_AGAIN_MS
  }

  /** The nozzle is cool enough for this page; the printer also knows its heat sink, and may want a little longer. */
  async shutdownWhenCool () {
    // The printer may take longer to answer than the time between two asks: one at a time.
    if (this.askedLately()) return
    this.shutdownAskedAt = Date.now()
    this.shutdownAsking = true
    try {
      await this.shutdownAsked(true)
    } finally {
      this.shutdownAsking = false
    }
  }

  /** Asks the printer to switch itself off. `waiting`: the row says that it cools, and goes on saying so. */
  async shutdownAsked (waiting: boolean) {
    const slug = this.openSlug
    if (!waiting) this.sayShutdown('running', RESTART_WORDS.asking, '')
    const name = this.printerName
    const answer = await askForShutdown(this.$httpClient)
    // Taken, or no answer: it may be going off.
    if (answer.kind !== 'refused') this.sentTo = name
    // Another printer is open now, or the wait was called off meanwhile.
    if (!this.stillOpen(slug) || (waiting && !this.timers.shutdown)) return
    if (waiting && answer.kind === 'refused' && answer.reason === 'cooling') return
    this.untrack('shutdown')
    // The wait is over, whatever the answer: nothing of it is left for the next one.
    this.coolingFor = null
    if (answer.kind === 'refused') return this.sayShutdown('failed', RESTART_WORDS.notOff, answer.message)
    if (answer.kind === 'silent') return this.sayShutdown('failed', RESTART_WORDS.noAnswer, RESTART_WORDS.noAnswerLine)
    this.sayShutdown('running', RESTART_WORDS.goingOff, RESTART_WORDS.goingOffLine)
    markHostOff()
    this.awaitBack()
    const since = Date.now()
    this.timers.shutdown = window.setInterval(() => {
      if (this.socketConnected && Date.now() - since < NOT_STARTED_AFTER_S * 1000) return
      this.untrack('shutdown')
      // Gone: the page says "Off" now. Still here: it was called off at the last look.
      if (!this.socketConnected) return this.$delete(this.runs, 'shutdown')
      clearHostOff()
      awaitPrinterOver()
      this.sayShutdown('failed', RESTART_WORDS.notOff, RESTART_WORDS.notOffLine)
    }, 500)
  }

  /**
   * The printer is away because it was asked to restart or go off: nothing opens it anew meanwhile (KAN-14142). Until "Not
   * back yet" at the longest: from then on it may be somewhere else.
   */
  awaitBack () {
    awaitPrinter(this.$store.state?.config?.apiUrl ?? '', Date.now() + NOT_BACK_AFTER_S * 1000)
  }

  untrack (key: string) {
    if (this.timers[key]) window.clearInterval(this.timers[key])
    delete this.timers[key]
  }

  /**
   * The row turns into its progress line: running, then back (when it
   * answers again) or failed, with the reason in Klipper's words.
   */
  track (key: string, run: { running: string, back: string, failed: string, eta: number, isUp: () => boolean, failure?: () => string | null, needsDown?: boolean, proof?: () => Promise<boolean | null>, timeout?: number, runningLine?: string, failedLine?: string, notStarted?: { after: number, title: string, line: string } }) {
    this.untrack(key)
    const startedAt = Date.now()
    const timeout = (run.timeout ?? Math.max(60, run.eta * 4)) * 1000
    let sawDown = false
    let proving = false
    let upSince = 0
    /** It answers again. Only `proof` tells a restart from a connection that dropped. */
    const prove = async (elapsed: number) => {
      proving = true
      const timer = this.timers[key]
      const started = await run.proof?.()
      proving = false
      if (this.timers[key] !== timer) return
      if (started) return finish('back', run.back, `Restarted ${clock(Date.now())} · ${took(elapsed)}`)
      if (started === false) sawDown = false
      else if (Date.now() - upSince > PROOF_WITHIN_MS) finish('failed', RESTART_WORDS.connectedAgain, RESTART_WORDS.connectedAgainLine)
    }
    this.$set(this.runs, key, { phase: 'running', title: run.running, line: run.runningLine ?? runningLine(run.eta), startedAt })
    const awaits = key === 'computer'
    const finish = (phase: 'back' | 'failed', title: string, line: string) => {
      this.untrack(key)
      if (awaits) awaitPrinterOver()
      this.$set(this.runs, key, { phase, title, line, startedAt })
    }
    const tick = () => {
      const elapsed = Date.now() - startedAt
      const up = run.isUp()
      if (!up) sawDown = true
      if (!up || !upSince) upSince = Date.now()
      if (proving) return
      const why = elapsed > 2000 && sawDown ? run.failure?.() : null
      if (why) return finish('failed', run.failed, why)
      if (up && sawDown && run.proof) {
        prove(elapsed)
        return
      }
      if (up && (sawDown || (!run.needsDown && elapsed > 2500))) return finish('back', run.back, `Restarted ${clock(Date.now())} · ${took(elapsed)}`)
      if (run.notStarted && !sawDown && elapsed > run.notStarted.after * 1000) return finish('failed', run.notStarted.title, run.notStarted.line)
      if (elapsed <= timeout) return
      if (!run.failedLine) return finish('failed', run.failed, `No answer after ${took(elapsed).replace('took ', '')}.`)
      // Says what to do and keeps looking: a printer switched off and on comes back too.
      if (this.runs[key]?.phase === 'running') this.$set(this.runs, key, { phase: 'failed', title: run.failed, line: run.failedLine, startedAt })
    }
    if (awaits) this.awaitBack()
    this.timers[key] = window.setInterval(tick, 500)
  }

  async restart (name: string) {
    const key = this.svcKey(name)
    if (this.checking || this.rowBusy(key)) return
    if (this.question) return this.sayQuestionStands()
    this.yesAt = 0
    if (name === 'klipper') {
      if (!(await this.confirmKlipperRestart(`Restart ${name}`))) return
    } else if (name === this.moonrakerServiceName && this.printNow()) {
      if (!(await this.confirmPrintStop(`Restart ${name} on ${this.questionName}`))) return
    } else if (this.away && !canStopService(name, true)) {
      if (!(await this.ask('This page reaches the printer through it, so it drops for a few seconds.', `Restart ${name}?`, 'Restart', false))) return
    } else if (!(await this.unasked())) return
    if (!this.mayGo()) return
    await this.serviceRestartByName(name)
    const service = () => ((this.$store.getters['server/getServices'] as ServiceInfo[]) ?? []).find(s => s.name === name)
    const klippy = name === 'klipper'
    const socket = name === this.moonrakerServiceName
    this.track(key, {
      running: `Restarting ${name}…`,
      back: `${name} is back`,
      failed: `${name} didn't come back`,
      eta: 10,
      isUp: () => socket ? this.socketConnected : klippy ? this.socketConnected && this.klippyReady : service()?.active_state === 'active',
      failure: () => klippy ? this.klippyFailure : service()?.active_state === 'failed' ? `It failed to start (${service()?.sub_state || 'failed'}).` : null
    })
  }

  async start (name: string) {
    await this.serviceStartByName(name)
  }

  async stop (name: string) {
    if (!canStopService(name, this.away)) return
    if (await this.ask("It stays stopped until it's started here or the computer restarts.", `Stop ${name}?`, 'Stop')) await this.serviceStopByName(name)
  }

  async togglePower (device: Device) {
    const confirm = this.$store.state.config.uiSettings.general.confirmOnPowerDeviceChange
    const next = device.status === 'on' ? 'off' : 'on'
    if (confirm && !(await this.ask(next === 'off' ? 'Whatever runs from it loses power at once.' : 'It switches on straight away.', `Turn ${device.device} ${next}?`, `Turn ${next}`, next === 'off'))) return
    SocketActions.machineDevicePowerToggle(device.device, next, `${this.$waits.onDevicePowerToggle}${device.device}`)
  }

  // -- the computer -----------------------------------------------------------------

  get hostFacts (): Array<{ label: string, value: string }> {
    const cpu = this.systemInfo?.cpu_info
    const facts: Array<{ label: string, value: string | null | undefined }> = [
      { label: 'Name on the network', value: this.$store.state.printer.printer.info?.hostname },
      { label: 'Board', value: cpu?.model || cpu?.hardware_desc },
      { label: 'Processor', value: [cpu?.processor, cpu?.cpu_count ? `${cpu.cpu_count} cores` : '', cpu?.bits].filter(Boolean).join(' · ') || cpu?.cpu_desc },
      { label: 'Memory', value: cpu?.total_memory ? fileSize(cpu.total_memory * 1024) : null },
      { label: 'Operating system', value: osName(this.systemInfo?.distribution) },
      { label: 'Network', value: networkLines(this.systemInfo?.network).join('\n') || null },
      { label: 'Klipper', value: this.$store.state.printer.printer.info?.software_version },
      { label: 'Moonraker', value: this.$store.state.server.info?.moonraker_version },
      { label: 'Runs in', value: this.systemInfo?.virtualization?.virt_type && this.systemInfo.virtualization.virt_type !== 'none' ? `${this.systemInfo.virtualization.virt_type} (${this.systemInfo.virtualization.virt_identifier})` : null }
    ]
    return [...facts.filter((f): f is { label: string, value: string } => !!f.value), ...this.sdFacts]
  }

  copiedKey: string | null = null

  /**
   * Networking information (KAN-9221): the debug details that used to sit under
   * the rail's route — the printer's address, its muon.local name, the route,
   * the endpoint id and the network interfaces. Read-only, with a copy button
   * per row; a row with no known value is left out rather than guessed.
   */
  get networkingFacts (): Array<{ key: string, label: string, value: string }> {
    const apiUrl = (this.$store.state.config.apiUrl as string | undefined) || ''
    const hostname = ((this.$store.state.printer.printer.info?.hostname as string | undefined) ?? '').trim()
    const instances = (this.$store.state.config.instances as Array<{ apiUrl?: string, mdnsHost?: string, endpointId?: string }> | undefined) ?? []
    const currentInstance = entryAt(instances, apiUrl)
    const savedMdns = currentInstance?.mdnsHost
    const mdnsHost = savedMdns || (hostname && !hostname.includes(':') ? (hostname.includes('.') ? hostname : `${hostname}.local`) : '')
    const route = routeLabel(this.$store.state, this.away)
    // The printer's own endpoint id, from its saved instance (over a remote
    // route, the cloud printer being visited). Not cloudState.endpointId:
    // that is this browser's endpoint, not the printer's.
    const endpointId = currentInstance?.endpointId || (this.away ? cloudState.activePrinterId ?? '' : '')
    const interfaces = networkLines(this.systemInfo?.network).join('\n')
    // Reading the shared current network makes the Wi-Fi row follow the poll.
    const wifi = wifiCurrentState.known ? (wifiCurrentState.ssid.trim() || 'Not connected to Wi-Fi') : ''
    const facts: Array<{ key: string, label: string, value: string | null }> = [
      { key: 'address', label: 'Printer address', value: apiUrl ? hostOf(apiUrl) : null },
      { key: 'mdns', label: 'Network name (muon.local)', value: mdnsHost || null },
      { key: 'route', label: 'Current route', value: route },
      { key: 'endpoint', label: 'Endpoint ID', value: endpointId || null },
      { key: 'wifi', label: 'Wi-Fi network', value: wifi || null },
      { key: 'interfaces', label: 'Network interfaces', value: interfaces || null }
    ]
    return facts.filter((f): f is { key: string, label: string, value: string } => !!f.value)
  }

  async copyNetworking (fact: { key: string, value: string }) {
    try {
      await navigator.clipboard.writeText(fact.value)
      this.copiedKey = fact.key
      window.setTimeout(() => { if (this.copiedKey === fact.key) this.copiedKey = null }, 1500)
    } catch {
      // The text is on the page; copying is a convenience.
    }
  }

  get disk () {
    return diskUse(this.$store.getters['files/getUsage'], fileSize)
  }

  get sdFacts (): Array<{ label: string, value: string }> {
    const sd = (this.systemInfo?.sd_info ?? {}) as Record<string, string | number | undefined>
    const facts = [
      { label: 'Card', value: [sd.manufacturer, sd.product_name].filter(Boolean).join(' ') },
      { label: 'Size', value: sd.capacity ? String(sd.capacity) : '' },
      { label: 'Made', value: sd.manufacturer_date ? String(sd.manufacturer_date) : '' }
    ]
    return facts.filter(f => f.value)
  }

  // -- how busy ---------------------------------------------------------------------

  series (name: string): Points {
    return ((this.$store.state.charts[name] as Points | undefined) ?? [])
  }

  spark (points: Points, key: string): string | null {
    if (points.length < 2) return null
    const data = points.map(p => ({ date: p.date, [key]: Number(p[key]) || 0 }))
    const span = (data[data.length - 1].date.getTime() - data[0].date.getTime()) / 1000
    return chartLines(data as never, [key], Math.max(10, span), data[data.length - 1].date.getTime(), 200, 40).lines[0]?.path ?? null
  }

  /** The four bars of the Load tile. */
  get bars () {
    const memory = latest(this.series('memory'), 'memused')
    return loadBars({
      load: latest(this.series('klipper'), 'load'),
      cores: this.systemInfo?.cpu_info?.cpu_count || 1,
      memoryPercent: memory,
      memoryTotalKb: this.systemInfo?.cpu_info?.total_memory,
      disk: this.disk,
      temperature: (this.$store.state.server.cpu_temp as number | null) ?? null
    }, fileSize)
  }

  /** The four facts at the top: the computer's load and heat, memory, storage, and how many boards answer. */
  get factTiles (): Array<{ key: string, value: string, label: string, sub: string }> {
    const bar = (key: string) => this.bars.find(b => b.key === key)
    const cpu = bar('cpu')
    const temp = bar('temperature')
    const memory = bar('memory')
    const disk = bar('disk')
    const boards = this.boards
    const answering = boards.filter(b => b.status === 'Ready').length
    return [
      { key: 'computer', value: cpu?.value ?? '—', label: 'Computer', sub: temp && temp.value !== '—' ? temp.value : '' },
      { key: 'memory', value: memory?.value ?? '—', label: 'Memory', sub: memory?.sub ?? '' },
      { key: 'storage', value: disk?.value ?? '—', label: 'Storage', sub: disk?.sub ?? '' },
      { key: 'boards', value: String(boards.length), label: boards.length === 1 ? 'Board' : 'Boards', sub: !boards.length ? '' : answering === boards.length ? 'all answering' : `${answering} answering` }
    ]
  }

  get health () {
    return loadHealth(this.bars)
  }

  /** What Klipper, Moonraker and each board have been doing, as lines over time. */
  get activity () {
    const klipper = this.series('klipper')
    const moonraker = this.series('moonraker')
    const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v)}%`)
    const cores = this.systemInfo?.cpu_info?.cpu_count || 1
    const computer = this.series('klipper')
    const load = latest(computer, 'load')
    const memory = this.series('memory')
    return [
      { key: 'load', label: 'The computer', value: load === null ? '—' : load.toFixed(2), sub: `load, of ${cores} ${cores === 1 ? 'core' : 'cores'}`, path: this.spark(computer, 'load') },
      { key: 'memory', label: 'Memory', value: pct(latest(memory, 'memused')), sub: 'in use', path: this.spark(memory, 'memused') },
      { key: 'klipper', label: 'Klipper', value: pct(latest(klipper, 'cputime_change')), sub: 'of a core', path: this.spark(klipper, 'cputime_change') },
      { key: 'moonraker', label: 'Moonraker', value: pct(latest(moonraker, 'load')), sub: 'of a core', path: this.spark(moonraker, 'load') },
      ...this.mcus.map(m => {
        const points = this.series(m.name)
        return { key: m.name, label: this.boardName(m.name), value: pct(latest(points, 'load') !== null ? latest(points, 'load')! * 100 : null), sub: 'busy', path: this.spark(points, 'load') }
      })
    ]
  }

  // -- control boards ---------------------------------------------------------------

  get mcus (): MCU[] {
    return (this.$store.getters['printer/getMcus'] as MCU[]) ?? []
  }

  boardName (name: string): string {
    if (name === 'mcu') return 'Main board'
    return name.replace(/^mcu\s+/, '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())
  }

  get boards () {
    return this.mcus.map(m => {
      const c = (m.mcu_constants ?? {}) as Record<string, string | number>
      const facts = [
        { label: 'Chip', value: String(c.MCU ?? '') },
        { label: 'Speed', value: c.CLOCK_FREQ ? frequency(Number(c.CLOCK_FREQ)) : '' },
        { label: 'Firmware', value: m.mcu_version ?? '' }
      ].filter(f => f.value)
      const line = [c.MCU, c.CLOCK_FREQ ? frequency(Number(c.CLOCK_FREQ)) : '', m.mcu_version].filter(Boolean).join(' · ')
      const ready = !!m.mcu_version
      return { name: m.name, title: this.boardName(m.name), facts, line, status: ready ? 'Ready' : 'Not reporting', tone: ready ? 'ok' as const : 'off' as const, raw: m }
    })
  }
}
</script>

<style lang="scss" scoped>
  .sys__top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 16px;
  }

  .sys__summary {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 14px;
  }

  .sys__buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .sys__printing {
    flex-basis: 100%;
    text-align: right;
  }

  // The Host and Networking lists: the same label/value rows as every other
  // System section (KAN-9234). They must not carry the tiles' grid class.
  .sys__host {
    margin: 0;

    dd {
      margin: 0;
    }

    dt {
      color: var(--m3d-text-muted);
      font-weight: 400;
    }

    .srow__v {
      white-space: pre-line;
    }
  }

  .sys__svc-btn {
    min-width: 92px;
    gap: 6px;
  }

  .sys__bars {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .sys__bar-head {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 5px;
    font-size: 14px;

    b {
      font-variant-numeric: tabular-nums;
    }

    small {
      color: var(--m3d-text-muted);
      font-weight: 400;
    }
  }

  .sys__tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 10px;
  }

  .sys__facts {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
    margin-bottom: 12px;
  }

  .sys__fact {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 14px 18px;
    border-radius: 18px;
    background: var(--m3d-surface);
    color: var(--m3d-text);

    b {
      font-size: 22px;
      font-weight: 600;
    }

    span {
      color: var(--m3d-text-muted);
      font-size: 13px;
    }
  }

  .sys--phone .sys__facts {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .sys__updates-link {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 14px 18px;
    border-radius: 18px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
    font-size: 14px;
    text-decoration: none;

    .sys__updates-go {
      margin-left: auto;
      color: var(--m3d-accent, #7fd6cf);
      white-space: nowrap;
    }
  }

  .sys__tile {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--m3d-surface-2);

    b {
      font-size: 20px;
      font-variant-numeric: tabular-nums;
    }
  }

  .sys__tile-label {
    color: var(--m3d-text-muted);
    font-size: 12px;
  }

  .sys__tile-sub {
    color: var(--m3d-text-subtle);
    font-size: 11px;
  }

  .sys__spark {
    width: 100%;
    height: 32px;

    path {
      fill: none;
      stroke: var(--m3d-accent);
      stroke-width: 1.5;
      vector-effect: non-scaling-stroke;
    }
  }

  // A phone: a row that holds a state and buttons wraps them under its name.
  .sys__rrow + .sys__rrow,
  .sys__advanced,
  .sys__off {
    border-top: 1px solid var(--m3d-border);
  }

  // The row that opens the two Klipper restarts, below everything else.
  .slist > .sys__advanced {
    order: 1;
    width: 100%;
    justify-content: space-between;
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  .slist > .sys__rrow--advanced {
    order: 2;
  }

  .slist > .sys__off {
    order: 3;
  }

  .sys__ico--danger {
    color: var(--m3d-danger, #ff5a5a);
  }

  .sys__refused {
    color: var(--m3d-warn, #f0b429) !important;
  }

  .sys__another { margin: 0 0 8px; }

  .sys__ask {
    margin: 0 0 8px;
    padding: 14px 16px;
    border: 1px solid var(--m3d-danger, #ff5a5a);
    border-radius: 12px;
    background: var(--m3d-surface-2);

    h3 {
      margin: 0 0 6px;
      font-size: 16px;
    }

    p {
      margin: 0 0 4px;
      font-size: 14px;
    }
  }

  .sys__asking {
    position: fixed;
    bottom: calc(88px + env(safe-area-inset-bottom));
    left: 50%;
    z-index: 6;
    margin: 0;
    padding: 8px 14px;
    border: 1px solid var(--m3d-border);
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface);
    font-size: 13px;
    white-space: nowrap;
    pointer-events: none;
    transform: translateX(-50%);
  }

  // The yes while it takes no press (KAN-15204): the look of a button that is off. It still gets the press, which then
  // does nothing. It does not move, and it is not given the focus (Tab still reaches it).
  .sys__yes--waits.cbtn,
  .sys__yes--waits.cbtn:hover,
  .sys__yes--waits.cbtn:active {
    opacity: 0.45;
    cursor: default;
    filter: none;
    transform: none;
  }

  .sys__ask-acts {
    position: sticky;
    bottom: var(--sys-bar, 0);
    padding: 8px 0;
    background: var(--m3d-surface-2);
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }

  // Taller than the screen: a soft edge above the answers says that more text follows. Its room below the text keeps
  // the last line clear of it once all of it has been scrolled to.
  .sys__ask--tall {
    p {
      margin-bottom: 20px;
    }

    .sys__ask-acts::before {
      content: '';
      position: absolute;
      right: 0;
      bottom: 100%;
      left: 0;
      height: 24px;
      background: linear-gradient(transparent, var(--m3d-surface-2));
      pointer-events: none;
    }
  }

  .sys__row-btn {
    min-width: 92px;
  }

  .sys__more {
    min-width: 40px;
    padding: 0 10px;
  }

  .sys__run {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    margin: 0 0 8px;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--m3d-surface-2);
  }

  /* Where the buttons would squeeze the words, they go below them. */
  .sys__run .srow__text {
    flex: 1 1 200px;
  }

  .sys__run .srow__act {
    margin-left: auto;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }

  .sys__run--back .sys__run-ico {
    color: var(--m3d-ok, #46c37b);
  }

  .sys__run--failed {
    background: color-mix(in srgb, var(--m3d-danger, #ff5a5a) 14%, var(--m3d-surface-2));

    .sys__run-ico {
      color: var(--m3d-danger, #ff5a5a);
    }
  }

  .sys__run-ico {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 20px;
  }

  .sys__spin {
    width: 16px;
    height: 16px;
    border: 2px solid var(--m3d-border);
    border-top-color: var(--m3d-accent, #3cc5b5);
    border-radius: 50%;
    animation: sys-spin 0.9s linear infinite;
  }

  @keyframes sys-spin {
    to { transform: rotate(360deg); }
  }

  .sys__menu {
    display: flex;
    flex-direction: column;
    min-width: 180px;
    padding: 6px;
    border: 1px solid var(--m3d-border);
    border-radius: 14px;
    background: var(--m3d-surface);
  }

  .sys__menu-item {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 40px;
    padding: 0 12px;
    border-radius: 10px;
    color: var(--m3d-text);
    font-size: 14px;
    text-align: left;

    &:hover,
    &:focus-visible {
      background: var(--m3d-surface-2);
    }
  }

  .sys__menu-item--danger {
    color: var(--m3d-danger, #ff5a5a);
  }

  /* A line's buttons go below it: beside it, two of them leave it no room. */
  .sys--phone .sys__run {
    flex-wrap: wrap;

    .srow__text {
      flex-basis: calc(100% - 32px);
    }

    .srow__act {
      flex-basis: 100%;

      &:empty {
        display: none;
      }
    }
  }

  .sys--phone {
    // Tap targets of 44px on a phone.
    .cbtn,
    .sys__more,
    .sys__menu-item {
      min-height: 44px;
    }

    .sys__more {
      min-width: 44px;
    }

    .sys__printing {
      text-align: left;
    }

    .sys__service {
      flex-wrap: wrap;

      .srow__text {
        flex-basis: calc(100% - 60px);
      }

      .srow__act {
        margin-left: auto;
      }
    }
  }
</style>

<style lang="scss">
  .v-dialog.v-bottom-sheet.sys-question-sheet {
    margin-bottom: var(--sys-bar, 0px);
    border-radius: 22px 22px 0 0 !important;

    .sys__ask {
      width: 100%;
      --bars: calc(var(--muon-bar-height, 64px) + var(--sys-bar, 0px));
      max-height: calc(100vh - var(--bars));
      max-height: calc(100dvh - var(--bars));
      overflow-y: auto;
      overflow-wrap: anywhere;
      margin: 0;
      padding: 0 5% 16px;
      border: none;
      border-radius: inherit;
      color: var(--m3d-text);
      background: var(--m3d-surface);
    }

    .sys__grip {
      display: grid;
      place-items: center;
      height: 32px;
      cursor: pointer;

      &::before {
        content: '';
        width: 38px;
        height: 4px;
        border-radius: 4px;
        background: var(--m3d-border-strong);
      }
    }

    h3 { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; font-size: 17px; }
    .frame-icon { flex: none; color: var(--m3d-danger); }
    p { font-size: 15px; }

    .sys__ask-acts {
      position: static;
      padding: 12px 0 0;
      flex-flow: column nowrap;
      background: transparent;
    }

    .cbtn {
      height: auto;
      min-height: 46px;
      min-width: 0;
      padding: 8px 14px;
      white-space: normal;
      border-radius: 14px;
      font-size: 15px;
    }

    .cbtn--danger { background: var(--m3d-danger); color: var(--m3d-surface) !important; }

    @media (orientation: landscape) {
      .sys__ask-acts { flex-direction: row; }
      .cbtn { flex: 0 1 auto; min-width: min(180px, 45%); }
    }
  }
</style>
