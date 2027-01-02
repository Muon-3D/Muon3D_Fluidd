<template>
  <div class="muon-setup-steps">
    <div
      v-if="addressAdvice"
      role="alert"
    >
      {{ addressAdvice }}
      <a
        v-if="onHotspot"
        href="http://10.42.0.1/setup"
      >{{ $t('app.muon.setup.start.open') }}</a>
    </div>
    <setup-gate-card
      v-if="screen === 'S9w' && gate"
      :gate="gate"
      :close-tid="closeTid"
      :closable="!pressStart"
      :body="gate.kind === 'held' ? freeWords : ''"
      :name="name"
      :busy="busy"
      @close="$emit('close')"
      @again="start"
    />
    <setup-press-card
      v-else-if="screen === 'S8p'"
      :name="name"
      :closable="!pressStart"
      :close-tid="closeTid"
      :watched="!overBluetooth"
      @close="$emit('close')"
      @pressed="$emit('pressed')"
    />
    <setup-frame
      v-else
      :tid="page.tid"
      :line="line"
      :step="page.step"
      :display="displayMode"
      :amber="page.screen === 'wrong'"
      :position="position"
      :entry="overBluetooth && page.view === 'wifi' ? 'code' : undefined"
      :view="reconnecting || lostFor >= 5 ? 'join' : page.view"
      :screen="page.screen"
      :name="name"
      :ssid="joiningSsid"
      :closable="!pressStart"
      :close-tid="closeTid"
      :suspended="!!plainAsk"
      :unreachable="unreachableMessage"
      @close="$emit('close')"
    >
      <template
        v-if="page.screen === 'account'"
        #eyebrow
      >
        <div class="optional">
          {{ word('account.optional') }}
        </div>
      </template>
      <template #title>
        {{ page.title }}
      </template>
      <template
        v-if="page.sub"
        #sub
      >
        {{ page.sub }}
      </template>
      <template #body>
        <div
          v-if="writeError && screen !== 'S7f'"
          role="alert"
          data-tid="write-error"
        >
          {{ writeError }}
        </div>
        <template v-if="unavailable">
          <a
            :href="printerPageUrl"
            data-tid="setup-unavailable-open"
          >{{ word('unavailable.open') }}</a>
        </template>
        <div
          v-else-if="screen === 'S1' && overBluetooth"
          class="note"
        >
          {{ word('extra.bluetooth') }}
        </div>
        <template v-else-if="screen === 'S3'">
          <div
            v-if="selectedNetwork"
            class="muon-setup-steps__join"
          >
            <template v-if="needsPassword(selectedNetwork)">
              <v-text-field
                v-model="password"
                v-bind="keyField(showPassword, selectedNetwork.ssid)"
                enterkeyhint="go"
                dense
                outlined
                hide-details="auto"
                :error-messages="passwordError"
                :readonly="busy || checking || !!plainAsk"
                data-tid="wifi-key"
                @keydown.enter="acceptEnter($event) && password && join(selectedNetwork)"
              >
                <template #append>
                  <wifi-eye v-model="showPassword" />
                </template>
              </v-text-field>
              <small>{{ $t('app.wifi.key_hint') }}</small>
            </template>
            <div class="setup-primary">
              <button
                type="button"
                :disabled="busy || (needsPassword(selectedNetwork) && !password)"
                data-tid="wifi-connect"
                @click="join(selectedNetwork)"
              >
                {{ word('wifi.join') }}
              </button>
            </div>
          </div>
          <div class="scan">
            <span>{{ scanning ? word('wifi.looking') : word(networks.length === 1 ? 'extra.one' : 'extra.nearby', { n: networks.length }) }}</span>
            <button
              :disabled="scanning"
              data-tid="wifi-scan"
              @click="scan(true)"
            >
              {{ word('wifi.scan') }}
            </button>
          </div>
          <div
            v-if="cable"
            class="scan"
          >
            {{ word('wifi.cable', { cable }) }}
            <button
              :disabled="busy"
              data-tid="wifi-cable"
              @click="useCable"
            >
              {{ word('wifi.use_cable') }}
            </button>
          </div>
          <div
            v-if="scanError"
            role="alert"
            data-tid="wifi-scan-error"
          >
            {{ scanError }}
          </div>
          <div
            v-else-if="!scanning && !networks.length"
            class="note"
            data-tid="wifi-none"
          >
            {{ word('wifi.nothing') }}
          </div>
          <button
            v-for="n in networks"
            :key="n.ssid"
            type="button"
            class="choice"
            :disabled="!!unusable(n) || busy"
            :aria-pressed="selected === n.ssid ? 'true' : 'false'"
            :data-tid="`wifi-${n.ssid}`"
            @click="choose(n)"
          >
            <span>{{ n.ssid }}<small>{{ unusable(n) || networkMeta(n) }}</small></span>
            <i
              :style="{ '--level': Math.ceil(n.signal / 25) }"
              aria-hidden="true"
            />
          </button>
          <plain-send-dialog
            v-if="plainAsk"
            :printer="name"
            :ways="encryptedWays"
            :blocked="plainAsk.blocked"
            :unconfirmed="plainAsk.unconfirmed"
            @way="takeWay"
            @send="sendPlainly"
            @cancel="cancelPlain"
          />
        </template>
        <template v-else-if="screen === 'S4'">
          <div
            v-if="applying"
            class="region-progress"
            role="progressbar"
            :aria-label="word('region.title')"
          />
          <ul class="checks">
            <li
              v-for="item in checklist"
              :key="item.label"
              :class="`is-${item.status}`"
            >
              <v-progress-circular
                v-if="item.status === 'now'"
                indeterminate
                size="12"
                width="2"
              />
              <v-icon
                v-else-if="item.status === 'done'"
                x-small
              >
                $check
              </v-icon>
              {{ item.label }}
            </li>
          </ul>
          <div
            v-if="here >= 60"
            class="note"
            role="status"
            data-tid="join-late"
          >
            {{ word('joining.late') }}
          </div>
        </template>
        <template v-else-if="screen === 'S4r'">
          <div
            v-if="joinError"
            role="alert"
            data-tid="join-error"
          >
            {{ joinError }}
          </div>
          <template v-else>
            <div
              class="note"
              data-tid="join-done"
            >
              {{ word('joined.sub', { ssid: network.ssid || word('extra.network') }) }}
            </div>
            <div class="note">
              {{ network.addresses.join(', ') }}<template v-if="network.hostname_local">
                · {{ network.hostname_local }}
              </template>
            </div>
            <div
              v-if="network.internet === false"
              class="note"
            >
              {{ word('joined.no_internet') }}
            </div>
            <div
              v-if="network.internet === 'portal'"
              role="alert"
            >
              {{ word('joined.portal', { ssid: network.ssid }) }}
            </div>
            <template v-if="!network.region_confirmed">
              <div
                v-if="!countries.length"
                class="note"
              >
                {{ word('region.line', { country: countryName(regionCountry) }) }}
              </div>
              <label
                v-else
                class="region"
              >
                {{ word('region.label') }}
                <select
                  :value="regionCountry || ''"
                  data-tid="region-pick"
                  @change="pickRegion"
                >
                  <option
                    v-if="!regionCountry"
                    value=""
                    disabled
                  />
                  <option
                    v-for="country in countries"
                    :key="country.code"
                    :value="country.code"
                  >{{ country.name }}</option>
                </select>
              </label>
              <div
                v-if="network.region_error"
                role="alert"
              >
                {{ regionError }}
              </div>
              <div class="note">
                {{ word(countries.length ? 'region.pick' : 'region.at_printer') }}
              </div>
            </template>
          </template>
        </template>
        <template v-else-if="screen === 'S5'">
          <form
            v-if="cursor === 'name'"
            @submit.prevent="saveName"
          >
            <v-text-field
              v-model="nameDraft"
              :label="word('name.label')"
              autocomplete="off"
              outlined
              dense
              hide-details="auto"
              :placeholder="state ? state.steps.name.derived : ''"
              data-tid="name-field"
            />
          </form>
          <template v-else-if="cursor === 'update'">
            <div
              v-if="overBluetooth && update.available"
              class="note"
              data-tid="update-ble-warning"
            >
              {{ word('update.sub') }} {{ word('extra.resume') }}
            </div>
            <div
              v-if="update.error"
              role="alert"
              data-tid="update-error"
            >
              {{ word('update.failed') }}
            </div>
          </template>
          <template v-else>
            <div
              role="radiogroup"
              :aria-label="word('extra.remote')"
            >
              <button
                v-for="option in remoteOptions"
                :key="option.mode"
                type="button"
                role="radio"
                class="choice"
                :aria-checked="remoteChoice === option.mode ? 'true' : 'false'"
                :disabled="!!option.disabled || busy"
                :data-tid="`remote-${option.mode}`"
                @click="remoteChoice = option.mode"
              >
                <span>{{ option.title }}<small>{{ option.disabled || option.detail }}</small></span>
              </button>
            </div>
            <div
              v-if="remote.error"
              role="alert"
              data-tid="remote-error"
            >
              {{ remoteError }}
            </div>
          </template>
        </template>
        <v-progress-linear
          v-else-if="screen === 'S5u'"
          :indeterminate="updateProgress === null"
          :value="updateProgress === null ? 0 : updateProgress"
          :aria-label="page.title"
          rounded
          data-tid="update-progress"
        />
        <template v-else-if="screen === 'S6'">
          <template v-if="link && link.phase === 'code' && link.code">
            <div
              class="link-code"
              data-tid="link-code"
              :aria-label="word('extra.code', { code: link.code.split('').join(' ') })"
            >
              {{ link.code }}
            </div>
            <div class="note">
              {{ word('extra.enter_code') }}
            </div>
            <a
              v-if="/^https?:\/\//i.test(link.url || '')"
              :href="link.url"
              target="_blank"
              rel="noopener"
              data-tid="link-open"
            >{{ word('link.open') }}</a>
          </template>
          <div
            v-else-if="link && link.phase === 'failed'"
            role="alert"
            data-tid="link-failed"
          >
            {{ word('link.failed') }}
          </div>
          <template v-else>
            <v-progress-circular
              indeterminate
              size="20"
              width="2"
            />
            <div
              v-if="here >= 30 && !(link && link.phase === 'offer')"
              class="note"
              role="status"
              data-tid="link-late"
            >
              {{ word('link.late') }}
            </div>
          </template>
        </template>
        <ul
          v-else-if="screen === 'S7'"
          class="checks"
        >
          <li
            v-for="item in readyItems"
            :key="item.id"
            :class="`is-${item.status}`"
            :data-tid="`ready-${item.id}`"
          >
            <v-progress-circular
              v-if="item.running"
              indeterminate
              size="12"
              width="2"
            />
            <v-icon
              v-else-if="item.status === 'done'"
              x-small
            >
              $check
            </v-icon>
            <span>{{ item.title }}</span>
            <small>{{ item.note }}</small>
            <button
              v-if="item.skippable"
              :disabled="busy"
              :data-tid="`ready-skip-${item.id}`"
              @click="skipReadyItem(item.id)"
            >
              {{ word('link.skip') }}
            </button>
          </li>
        </ul>
        <template v-else-if="screen === 'S7f'">
          <v-progress-circular
            v-if="!finishFailed"
            indeterminate
            size="20"
            width="2"
          />
          <div
            v-else
            role="alert"
            data-tid="write-error"
          >
            {{ writeError || word('finishing.failed') }}
          </div>
        </template>
        <template v-else-if="screen === 'S8' || screen === 'S10'">
          <div
            v-if="checksLeft"
            class="note"
          >
            {{ word('done.checks_left') }}
          </div>
          <div
            v-if="!overBluetooth && network.ssid && screen === 'S8'"
            class="note"
            data-tid="setup-back-to-wifi"
          >
            {{ word('done.back_to_wifi', { ssid: network.ssid }) }}
          </div>
          <slot name="done-note" />
        </template>
        <template v-else-if="screen === 'S9'">
          <div
            v-if="elsewhere"
            class="note"
          >
            {{ freeWords }}
          </div>
          <div
            v-else-if="network.addresses.length"
            class="note"
          >
            {{ word('joined.sub', { ssid: network.ssid || word('extra.network') }) }}
          </div>
          <slot
            v-if="!elsewhere || overBluetooth"
            name="elsewhere"
          />
        </template>
      </template>
      <template #main>
        <button
          v-if="unavailable"
          data-tid="setup-unavailable-again"
          @click="client.get()"
        >
          {{ word('gate.again') }}
        </button>
        <button
          v-else-if="screen === 'S0' && waitedLong"
          data-tid="setup-connecting-again"
          @click="client.get()"
        >
          {{ word('gate.again') }}
        </button>
        <button
          v-else-if="screen === 'S1'"
          :disabled="busy"
          data-tid="setup-start"
          @click="start"
        >
          {{ page.screen === 'online' ? word('not_set_up.finish') : $t('app.muon.new_printer.start') }}
        </button>
        <button
          v-else-if="screen === 'S3' && !selectedNetwork"
          disabled
          data-tid="wifi-connect"
        >
          {{ word('wifi.join') }}
        </button>
        <template v-else-if="screen === 'S4r'">
          <button
            v-if="joinError"
            data-tid="join-retry"
            @click="tryAgain"
          >
            {{ word('wifi.again') }}
          </button>
          <button
            v-else-if="!network.region_confirmed"
            :disabled="busy || applying || !regionCountry"
            data-tid="region-confirm"
            @click="confirmRegion"
          >
            {{ word('region.confirm') }}
          </button>
          <button
            v-else
            data-tid="join-continue"
            @click="acknowledge"
          >
            {{ word('joined.continue') }}
          </button>
        </template>
        <template v-else-if="screen === 'S5'">
          <button
            v-if="cursor === 'name'"
            :disabled="busy || !nameDraft.trim()"
            data-tid="name-save"
            @click="saveName"
          >
            {{ word('name.continue') }}
          </button>
          <button
            v-else-if="cursor === 'update'"
            :disabled="busy"
            data-tid="update-go"
            @click="update.available ? installUpdate() : updateLater()"
          >
            {{ word(update.available ? 'update.install' : 'name.continue') }}
          </button>
          <button
            v-else
            :disabled="busy || !remoteChoice || remoteBlocked"
            data-tid="remote-continue"
            @click="remoteChoice && chooseRemote(remoteChoice)"
          >
            {{ word('name.continue') }}
          </button>
        </template>
        <button
          v-else-if="screen === 'S6' && link && link.phase === 'failed'"
          :disabled="busy"
          data-tid="link-retry"
          @click="chooseRemote('cloud')"
        >
          {{ word('gate.again') }}
        </button>
        <button
          v-else-if="screen === 'S7f' && finishFailed"
          :disabled="busy"
          data-tid="setup-finish-again"
          @click="finish"
        >
          {{ word('finishing.again') }}
        </button>
        <slot
          v-else-if="screen === 'S8' || screen === 'S10'"
          name="done"
        />
      </template>
      <template #quiet>
        <slot
          v-if="screen === 'S1'"
          name="start"
        />
        <template v-else-if="screen === 'S3'">
          <button
            v-if="!confirmSkip"
            data-tid="wifi-skip"
            @click="confirmSkip = true"
          >
            {{ word('wifi.skip') }}
          </button>
          <div
            v-else
            data-tid="wifi-skip-confirm"
          >
            {{ word('wifi.skip_ask') }}
            <button @click="confirmSkip = false">
              {{ word('wifi.keep') }}
            </button>
            <button
              :disabled="busy"
              data-tid="wifi-skip-yes"
              @click="skipNetwork"
            >
              {{ word('wifi.skip_yes') }}
            </button>
          </div>
        </template>
        <button
          v-else-if="screen === 'S4' && state?.op?.kind === 'join'"
          :disabled="busy"
          data-tid="join-cancel"
          @click="cancelJoin"
        >
          {{ word('joining.cancel') }}
        </button>
        <button
          v-else-if="screen === 'S4r' && joinError"
          data-tid="join-another"
          @click="chooseAnother"
        >
          {{ word('wifi.other') }}
        </button>
        <button
          v-else-if="screen === 'S5' && cursor === 'update' && update.available"
          :disabled="busy"
          data-tid="update-later"
          @click="updateLater"
        >
          {{ word('update.later') }}
        </button>
        <button
          v-else-if="page.screen === 'account' || screen === 'S6'"
          :disabled="busy"
          data-tid="remote-skip"
          @click="chooseRemote('later')"
        >
          {{ word(screen === 'S6' ? 'link.skip' : 'account.not_now') }}
        </button>
        <button
          v-else-if="screen === 'S7'"
          :disabled="busy"
          data-tid="ready-later"
          @click="calibrateLater"
        >
          {{ word('calibration.later') }}
        </button>
        <button
          v-if="(screen === 'S5' || screen === 'S7') && previous"
          :disabled="busy"
          data-tid="setup-back"
          @click="goBack"
        >
          {{ word('name.back') }}
        </button>
        <button
          v-if="screen === 'S6'"
          :disabled="busy"
          data-tid="link-cancel"
          @click="cancelLink"
        >
          {{ word('name.back') }}
        </button>
      </template>
    </setup-frame>
  </div>
</template>

<script lang="ts">
import { acceptEnter, keyField, watchKeyField } from '@/components/widgets/wifi/keyField'
import PlainSendDialog from '@/components/widgets/wifi/PlainSendDialog.vue'
import WifiEye from '@/components/widgets/wifi/WifiEye.vue'
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { GATEWAY_STATUSES, POLL_INTERVAL_MS, SetupHttpError, type PostOptions, type SetupClient } from '@/services/muon-setup/client'
import { isOwnHotspot } from '@/services/muon-cloud/private-address'
import { setupAddressMessage } from '@/services/muon-setup/refused'
import { pageLanguageFor } from '@/services/muon-setup/language'
import { holdsSetup, screenFor, type ScreenId } from '@/services/muon-setup/screen'
import { frameSteps, previousStep } from '@/services/muon-setup/steps'
import { setLocal, setupState, type SetupGate } from '@/services/muon-setup/state'
import type { LinkState, SetupNetwork, SetupResult, SetupState, StepId } from '@/services/muon-setup/types'
import { joinErrorCopy, validPsk, writeErrorCopy } from '@/services/muon-setup/wifiCopy'
import { browserForbidsPlain, unconfirmedText, type EncryptedWay } from '@/services/wifi/plain-send'
import SetupFrame from './SetupFrame.vue'
import type { View } from './stage'
import SetupGateCard from './SetupGateCard.vue'
import SetupPressCard from './SetupPressCard.vue'

export type PrinterCheck = 'match' | 'mismatch' | 'unknown'

type RemoteMode = 'local' | 'cloud' | 'later'

const READY_ITEMS = ['transport_clips', 'self_test', 'load_filament']

/** The printer has been silent this long: the Connecting card adds what to check. */
const CONNECTING_HINT_AFTER_MS = 15000

const JOIN_PHASES = ['saving', 'associating', 'authenticating', 'dhcp', 'internet_check', 'update_check']

/**
 * First-run setup's steps (05-phone-setup-page.md §3), in the shared
 * frame, for any page with a `SetupClient`: `/setup` on the printer's
 * hotspot, and Control setting a printer up over Bluetooth. Which screen
 * shows is `screenFor`'s answer alone; this component keeps no step order.
 * Steps that need someone at the printer (the first calibration, other
 * network and enterprise Wi-Fi) stay on its screen. Every wait here ends: by
 * itself, or with what to do next.
 */
@Component<SetupWifiSteps>({
  components: { SetupFrame, WifiEye, SetupGateCard, SetupPressCard, PlainSendDialog },
  provide () { return this.saysReconnecting ? { setupConnection: this.connection } : {} }
})
export default class SetupWifiSteps extends Vue {
  @Prop({ type: Object, required: true })
  readonly client!: SetupClient

  get closeTid () { return this.overBluetooth ? 'ble-setup-close' : undefined }
  get applying () { return this.state?.op?.kind === 'region_apply' }
  get elsewhere () { return this.state?.driver && this.state.driver.kind !== 'panel' }

  word (key: string, values: Record<string, unknown> = {}): string {
    return this.$t('app.muon.stage.' + key, { name: this.name, ...values }).toString()
  }

  // The printer still decides which step is current. Different prompts can
  // share a camera view, but each has its own heading and focus.
  get page () {
    const show = (screen: string, view: View, step: number, title: string, sub = '', tid?: string) =>
      ({ screen, view, step, title, sub, tid })
    if (this.unavailable) return show('unsupported', 'none', 0, this.word('unavailable.title'), this.word('unavailable.body'), 'setup-unavailable')
    switch (this.screen) {
      case 'S0': return show('connecting', 'search', 0, this.word('connecting.title'), this.waitedLong ? this.waitedHint : '', 'setup-connecting')
      case 'S1': return this.network.addresses.length && this.cursor === 'name'
        ? show('online', 'joined', 3, this.word('not_set_up.title'), this.word('not_set_up.sub'))
        : show('start', 'find', this.overBluetooth ? 2 : 0, this.word('start.title'), this.display)
      case 'S3': return this.selectedNetwork
        ? show('key', 'pass', 2, this.selectedNetwork.ssid)
        : show('wifi', 'wifi', 2, this.word('wifi.title'))
      case 'S4': return this.applying
        ? show('region', 'region', 2, this.word('region.title'), this.word(this.overBluetooth ? 'region.sub' : 'extra.radio'))
        : show('joining', 'join', 2, this.word('joining.title', { ssid: this.joiningSsid }), this.word('joining.sub'))
      case 'S4r':
        if (this.joinError) return show('wrong', 'join', 2, this.word('wifi.failed_title'), String(this.network.error?.detail?.ssid ?? this.joiningSsid))
        return show(this.network.region_confirmed ? 'joined' : 'country', 'joined', 2, this.word('joined.title'))
      case 'S5':
        if (this.cursor === 'name') return show('name', 'name', 3, this.word('name.title'), this.word('name.sub'))
        if (this.cursor === 'update') {
          return show('update', 'pass', 3, this.word(this.update.available ? 'update.title' : 'update.current'),
            this.word(this.update.available ? 'extra.available' : 'extra.version', { current: this.update.current, available: this.update.available }))
        }
        return show('account', 'account', 4, this.word('account.title'), this.word('account.sub'))
      case 'S5u': return show('install', 'pass', 3, this.word('update.updating'), this.word('update.keep_on'))
      case 'S6': return show('link-' + (this.link?.phase || 'waiting'), 'account', 4, this.word('link.title'), this.linkSub)
      case 'S7': return show('calibration', 'hot', 4, this.word('calibration.title'), this.word('calibration.sub'))
      case 'S7f': return show('finishing', 'dark', 4, this.word('finishing.title'), this.finishFailed ? '' : this.word('finishing.sub'), 'setup-finishing')
      case 'S8':
      case 'S10': return show('ready', 'ready', 5, this.name, this.word('done.ready'))
      default: return this.elsewhere
        ? show('elsewhere', 'region', 2, this.word('elsewhere.title'), this.word('elsewhere.body', { device: this.deviceName }), 'setup-elsewhere')
        : show('panel', 'region', 2, this.word('at_printer.title'), this.word('at_printer.body'))
    }
  }

  get displayMode () {
    if (this.page.screen === 'wrong' || this.page.screen === 'online') return 'idle'
    if (['update', 'install', 'calibration', 'finishing'].includes(this.page.screen)) return 'name'
    return undefined
  }

  get line () {
    if (this.applying || this.page.view === 'wifi') return 0
    if (this.page.view === 'join') return 0.74
    return this.page.view === 'joined' ? 1 : null
  }

  @Prop({ type: Boolean, default: false })
  readonly overBluetooth!: boolean

  /**
   * The person already pressed Start on the page around this one (the new-printer
   * start page): press this step's Start for them, once, when it first shows.
   */
  @Prop({ type: Boolean, default: false })
  readonly autoStart!: boolean

  /** The page around this one does not go on by itself once the printer is free: its words ask for Start. */
  @Prop({ type: Boolean, default: false })
  readonly pressStart!: boolean

  /** The page around this one has no line of its own for a printer that is away for a moment. */
  @Prop({ type: Boolean, default: false })
  readonly saysReconnecting!: boolean

  @Prop(Boolean) readonly reconnecting!: boolean

  /** Encrypted ways to this printer that are there now, offered before a plain send (KAN-12698). */
  @Prop({ type: Array, default: () => [] })
  readonly encryptedWays!: EncryptedWay[]

  /** Asked before a plain send, and again right before it. Without one the page's own printer is meant. */
  @Prop({ type: Function, default: null })
  readonly checkPrinter!: (() => Promise<PrinterCheck>) | null

  /** A join waiting for "send without encryption?". Dropped with the answer: the yes is never kept. */
  plainAsk: { network: SetupNetwork, blocked: boolean, unconfirmed: boolean } | null = null
  private checking = false

  private autoStarted = false
  private gone = false
  private cancelAutoWait: (() => void) | null = null
  private hintTimer: ReturnType<typeof setTimeout> | null = null
  /** The printer has stayed silent for a while: say what to check. */
  waitedLong = false

  get unavailable (): boolean {
    return setupState.unavailable && !this.state
  }

  get waitedHint (): string {
    return this.state?.hotspot?.ssid ? this.word('connecting.stay_on_wifi', { ssid: this.hotspotSsid }) : this.word('same_network')
  }

  /** The printer's own page: a plain link that loads Control fresh, as /setup's "Open" does. */
  get printerPageUrl (): string {
    return new URL(import.meta.env.BASE_URL || '/', window.location.href).href
  }

  networks: SetupNetwork[] = []
  cable: string | null = null
  scanning = false
  scanError: string | null = null
  selected: string | null = null
  acceptEnter = acceptEnter
  keyField = keyField
  password = ''
  private lastPrinter = ''
  private scanId = 0
  private generation = 0
  showPassword = false
  passwordError: string | null = null
  busy = false
  writeError: string | null = null
  addressAdvice: string | null = null

  get onHotspot () {
    return isOwnHotspot(location.hostname)
  }

  private refused (error: unknown, claim = false) {
    const message = String((error as Error)?.message ?? error)
    this.addressAdvice = error instanceof SetupHttpError && error.wrongAddress ? message : setupAddressMessage(message)
    if (this.addressAdvice) return
    this.writeError = claim || !(error instanceof SetupHttpError)
      ? message
      : GATEWAY_STATUSES.includes(error.status) ? this.cannotReach : this.word('extra.refused', { message })
  }

  private refusedResult (result: SetupResult) {
    this.addressAdvice = setupAddressMessage(result.error?.message)
    if (!this.addressAdvice) this.writeError = writeErrorCopy(result.error, this.name)
  }

  confirmSkip = false
  languages: string[] = []
  nameDraft = ''
  readyManifest: Array<Record<string, unknown>> = []
  regionOptions: { countries: string[], preselect: string | null } | null = null
  regionPicked: string | null = null
  finishFailed = false
  now = Date.now()
  /** When the screen that shows came up. */
  since = Date.now()
  private ticker: ReturnType<typeof setInterval> | null = null
  remoteChoice: RemoteMode | null = null

  get state (): SetupState | null {
    return setupState.state
  }

  get screen (): ScreenId {
    return screenFor(setupState.state, setupState.local, setupState.gate)
  }

  get gate (): SetupGate | null {
    return setupState.gate
  }

  /** When a printer another device holds is free again, and what to do then. */
  get freeWords (): string {
    if (!this.pressStart) {
      const held = this.gate?.kind === 'held'
      if (this.autoStart && this.$i18n?.locale === 'en') {
        return this.$t(held ? 'app.muon.setup.gate.held.body' : 'app.muon.setup.elsewhere.free').toString()
      }
      return this.word(held ? 'gate.held.body' : 'elsewhere.free')
    }
    // Once something was set, the printer asks about the next device at its own screen.
    const key = this.state?.state === 'new' ? 'app.muon.setup.elsewhere.start' : 'app.muon.setup.elsewhere.start_yes'
    return this.$t(key).toString()
  }

  /** How long this screen has been up, in seconds. */
  get here (): number {
    return Math.max(0, (this.now - this.since) / 1000)
  }

  /** Seconds since the printer was last heard, where the page around this one does not say so itself. */
  get lostFor (): number {
    const since = setupState.disconnectedSince
    return this.saysReconnecting && this.state && since !== null ? Math.max(0, (this.now - since) / 1000) : 0
  }

  connection () {
    if (this.lostFor < 5) return ''
    const title = this.word('reconnecting.title')
    return this.lostFor < 15 ? title : title + '. ' + this.word('reconnecting.check_screen', { ssid: this.hotspotSsid })
  }

  get hotspotSsid (): string {
    return this.state?.hotspot?.ssid ?? 'Muon-…'
  }

  get deviceName (): string {
    const known = ['iphone', 'ipad', 'android', 'mac', 'windows', 'linux']
    const device = this.state?.driver?.device ?? ''
    const word = known.includes(device) ? device : 'other'
    return this.$t(`app.muon.setup.device.${word}`).toString()
  }

  /** The first calibration was left for later. */
  get checksLeft (): boolean {
    return this.state?.steps?.ready?.status === 'skipped'
  }

  get name (): string {
    return this.state?.printer.name ?? this.$t('app.muon.stage.printer').toString()
  }

  get display (): string {
    return this.state?.printer.display ?? this.name
  }

  get network (): SetupState['steps']['network'] {
    return this.state?.steps.network ?? {
      status: 'pending',
      kind: null,
      ssid: null,
      addresses: [],
      hostname_local: null,
      internet: null,
      error: null,
      region_confirmed: false,
      region_error: null
    }
  }

  get cursor () {
    return this.state?.cursor ?? null
  }

  get position (): string {
    const steps = frameSteps(this.state, this.screen)
    const at = steps.findIndex(step => step.status === 'on')
    if (at < 0) return ''
    return this.word(this.state?.state === 'complete' ? 'extra.total' : 'extra.step', { n: at + 1, total: steps.length })
  }

  /** Where Back goes: the printer's `goto` only takes an earlier done or skipped step. */
  get previous (): StepId | null {
    return previousStep(this.state)
  }

  get selectedNetwork (): SetupNetwork | null {
    return this.networks.find(n => n.ssid === this.selected) ?? null
  }

  get update (): SetupState['steps']['update'] {
    return this.state?.steps.update ?? { status: 'pending', current: '', available: null, error: null }
  }

  get updateProgress (): number | null {
    const progress = this.state?.op?.kind === 'update_install' ? this.state.op.progress : null
    return typeof progress === 'number' ? progress : null
  }

  get remote (): SetupState['steps']['remote'] {
    return this.state?.steps.remote ?? { status: 'pending', mode: null, link: null, error: null }
  }

  get link (): LinkState | null {
    return this.remote.link
  }

  /** Linking needs the internet and a synced clock (02 §5.9); say so rather than offer it. */
  get cloudBlocked (): string | null {
    if (!this.state) return null
    if (this.state.capabilities.cloud_link === false) return this.word('extra.no_cloud')
    if (this.network.internet !== true) return this.word('extra.offline')
    if (this.state.clock.synced !== true) return this.word('extra.clock')
    return null
  }

  /** The selected option is one the printer can't do right now. */
  get remoteBlocked (): boolean {
    return this.remoteChoice === 'cloud' && !!this.cloudBlocked
  }

  get remoteOptions () {
    return [
      {
        mode: 'cloud' as const,
        title: this.word('extra.cloud'),
        detail: this.word('extra.cloud_detail'),
        disabled: this.cloudBlocked
      },
      {
        mode: 'local' as const,
        title: this.word('extra.local'),
        detail: this.word('extra.local_detail'),
        disabled: null
      }
    ]
  }

  get remoteError (): string {
    const code = this.remote.error?.code
    if (code === 'no_internet') return this.word('extra.internet')
    if (code === 'clock_unsynced') return this.word('extra.unsynced')
    return this.word('extra.link_error')
  }

  get linkSub (): string {
    const link = this.link
    if (link?.phase === 'code') return this.word('link.sub')
    // KAN-12833: a printer may keep its owner's email to itself.
    if (link?.phase === 'offer') return link.account ? this.word('extra.confirm_account', { account: link.account }) : this.word('extra.confirm')
    if (link?.phase === 'linked') return link.account ? this.word('extra.linked_account', { account: link.account }) : this.word('extra.linked')
    if (link?.phase === 'failed') return ''
    return this.word('extra.getting')
  }

  get readyItems () {
    const manifest = this.readyManifest as Array<{ id?: string, required?: boolean }>
    // Until the manifest has loaded, nothing counts as optional.
    const required = new Set(manifest.length ? manifest.filter(i => i.required).map(i => i.id) : this.state?.steps.ready.items.map(i => i.id))
    const running = this.state?.op?.kind === 'ready_item' ? this.state.op.item : null
    return (this.state?.steps.ready.items ?? [])
      .filter(item => item.status !== 'hidden')
      .map(item => ({
        id: item.id,
        status: item.status,
        title: READY_ITEMS.includes(item.id) ? this.word('extra.' + item.id) : item.id.replace(/_/g, ' '),
        running: running === item.id,
        note: this.word('extra.' + (running === item.id
          ? 'running'
          : item.status === 'pending' ? required.has(item.id) ? 'needed' : 'optional' : item.status)),
        // Required items always happen; the phone can only skip the optional ones.
        skippable: !required.has(item.id) && item.status === 'pending' && running !== item.id
      }))
  }

  get joiningSsid (): string {
    return this.state?.op?.target ?? this.selected ?? this.network.ssid ?? this.word('extra.network')
  }

  get checklist () {
    const op = this.state?.op
    const at = JOIN_PHASES.indexOf(String(op?.phase ?? 'saving'))
    const step = (label: string, phase: string) => {
      const i = JOIN_PHASES.indexOf(phase)
      return { label, status: at > i ? 'done' : at === i ? 'now' : 'next' }
    }
    const items = [
      step(this.word('extra.accepted'), 'authenticating'),
      step(this.word('extra.address'), 'dhcp'),
      step(this.word('extra.checking'), 'internet_check'),
      step(this.word('extra.updates'), 'update_check')
    ]
    if (op?.kind === 'region_apply') items.unshift({ label: this.word('extra.setting'), status: 'now' })
    return items
  }

  get joinError (): string | null {
    const error = this.network.error
    if (!error || error.code === 'portal_required') return null
    const ssid = String(error.detail?.ssid ?? this.network.ssid ?? this.word('extra.network'))
    return error.code === 'wrong_password' ? this.word('wifi.wrong') : joinErrorCopy(error, this.name, ssid)
  }

  get regionCountry (): string | null {
    return this.regionPicked ?? this.state?.region?.detected_country ?? this.regionOptions?.preselect ?? null
  }

  /** The countries this printer takes, by name. */
  get countries (): Array<{ code: string, name: string }> {
    return (this.regionOptions?.countries ?? [])
      .map(code => ({ code, name: this.countryName(code) }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  get regionError (): string {
    const code = this.network.region_error?.code
    if (code === 'region_busy') return this.word('extra.busy')
    if (code === 'needs_reregistration') return this.word('extra.registration')
    return this.word('extra.region_error')
  }

  @Watch('cursor', { immediate: true })
  onCursor (cursor: string | null) {
    if (cursor === 'name') this.nameDraft = this.state?.steps.name.value || this.state?.steps.name.derived || ''
    if (cursor === 'remote') this.remoteChoice = this.cloudBlocked ? 'local' : 'cloud'
    this.addressAdvice = null
    this.writeError = null
  }

  /** The internet or clock went while "Link to my account" was picked: fall back to the choice that works. */
  @Watch('cloudBlocked')
  onCloudBlocked (blocked: string | null) {
    if (blocked && this.remoteChoice === 'cloud') this.remoteChoice = 'local'
  }

  @Watch('screen', { immediate: true })
  onScreen (screen: ScreenId) {
    if (this.claimAgain !== null) {
      clearTimeout(this.claimAgain)
      this.claimAgain = null
    }
    this.since = this.now = Date.now()
    if (screen === 'S0') this.showPassword = false
    else if (screen !== 'S3') this.clearPassword()
    if (screen === 'S7f') this.finish()
    this.maybeAutoStart()
  }

  /** A write that got no answer, and the state that came next shows that it did not arrive. */
  @Watch('writeLost')
  onWriteLost (lost: boolean) {
    if (!lost) return
    this.writeError = this.$t('app.muon.setup.start.lost', { name: this.name }).toString()
    setLocal({ joinRev: null })
    setupState.lostWrite = null
  }

  get writeLost (): boolean {
    return setupState.lostWrite?.failed === true
  }

  /** The page around this one may say "start" only once it knows this is the right printer. */
  @Watch('autoStart')
  onAutoStart (on: boolean) {
    if (on) this.maybeAutoStart()
    else this.cancelAutoWait?.()
  }

  maybeAutoStart () {
    if (this.screen === 'S1' && this.autoStart && !this.autoStarted) {
      this.autoStarted = true
      this.startWhenReady()
    }
  }

  beforeDestroy () {
    this.gone = true
    if (this.claimAgain !== null) clearTimeout(this.claimAgain)
    this.cancelAutoWait?.()
    if (this.hintTimer !== null) clearTimeout(this.hintTimer)
    if (this.ticker !== null) clearInterval(this.ticker)
  }

  private optionsLoaded: Promise<unknown> = Promise.resolve()

  created () {
    watchKeyField(this, () => { if (document.hidden) this.showPassword = false }, this.clearPassword)
    this.$watch(() => setupState.disconnectedSince, () => { this.showPassword = false })
    this.hintTimer = setTimeout(() => { this.waitedLong = true }, CONNECTING_HINT_AFTER_MS)
    this.ticker = setInterval(() => { this.now = Date.now() }, 1000)
    this.optionsLoaded = Promise.resolve(this.client.options())
      .then(o => {
        this.languages = (o.languages ?? []).map(l => l.code)
        this.readyManifest = o.ready_manifest?.items ?? []
        this.regionOptions = o.region ?? null
      })
      .catch(() => {})
  }

  /** Start for the person: after the language list has loaded, but never waiting on it for long. */
  async startWhenReady () {
    this.busy = true
    // The immediate `screen` watcher runs before created(): let it set `optionsLoaded` first.
    await Promise.resolve()
    let timer: ReturnType<typeof setTimeout> | null = null
    await Promise.race([
      this.optionsLoaded,
      new Promise<void>(resolve => {
        timer = setTimeout(resolve, 2000)
        this.cancelAutoWait = () => { if (timer !== null) clearTimeout(timer); resolve() }
      })
    ])
    if (timer !== null) clearTimeout(timer)
    this.cancelAutoWait = null
    this.busy = false
    // Gone, or the page around this one took its "start" back (a mismatch): claim nothing.
    if (this.gone || !this.autoStart) {
      this.autoStarted = false
      return
    }
    await this.start()
  }

  countryName (code: string | null): string {
    if (!code) return this.word('extra.undetected')
    try {
      return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code
    } catch {
      return code
    }
  }

  unusable (n: SetupNetwork): string | null {
    if (!n.supported || n.security === 'wep') return this.word('extra.unsupported')
    if (n.security === 'enterprise') return this.word('extra.enterprise')
    if (!n.channel_permitted) return this.word('extra.channel')
    return null
  }

  networkMeta (n: SetupNetwork): string {
    const parts = [`${n.signal}%`, n.band ? `${n.band} GHz` : '']
    if (this.needsPassword(n)) parts.unshift(this.word('extra.secured'))
    if (n.saved) parts.push(this.word('extra.saved'))
    return parts.filter(Boolean).join(' · ')
  }

  needsPassword (n: SetupNetwork): boolean {
    return !['open', 'owe'].includes(n.security)
  }

  // Keep the selection through a gap only when the same printer answers again.
  @Watch('state.printer.fingerprint', { immediate: true })
  onPrinter (printer?: string) {
    if (!this.state || (printer && printer === this.lastPrinter)) return
    this.lastPrinter = printer ?? ''
    this.networks = []
    this.cable = null
    this.selected = null
    this.clearPassword()
  }

  get wifiPrinter (): string | null {
    return this.screen === 'S3' ? this.lastPrinter : null
  }

  @Watch('wifiPrinter', { immediate: true })
  onWifiPrinter (printer: string | null) {
    if (printer === null) this.scanId++
    else this.scan(true)
  }

  async scan (rescan: boolean) {
    const id = ++this.scanId
    this.scanning = true
    this.scanError = null
    const result = await this.client.networks(rescan).catch(() => null)
    if (id !== this.scanId) return
    this.scanning = false
    if (!result) this.scanError = this.word('extra.no_scan')
    else if (!result.ok) this.scanError = this.word('extra.scan_error')
    // No answer says nothing about the networks: the list stays as it was.
    if (result) {
      this.networks = result.networks ?? []
      this.cable = result.ethernet?.carrier ? result.ethernet.address : null
    }
    const current = this.selectedNetwork
    if (!current) this.showPassword = false
    // A key typed for a protected network never stands in the row of an open one of that name.
    else if (this.password && !this.needsPassword(current)) {
      this.selected = null
      this.clearPassword()
    }
  }

  @Watch('client')
  private clearPassword () {
    this.generation++
    this.password = ''
    this.passwordError = null
    this.showPassword = false
    this.plainAsk = null
  }

  choose (n: SetupNetwork) {
    if (this.selected !== n.ssid) {
      this.selected = n.ssid
      this.clearPassword()
    }
    this.addressAdvice = null
    this.writeError = null
    this.$nextTick(() => {
      const copy = this.$el.querySelector('.copy')
      if (copy) copy.scrollTop = 0
      this.$el.querySelector<HTMLElement>(this.needsPassword(n) ? '.muon-setup-steps__join input' : 'h1')?.focus({ preventScroll: true })
    })
  }

  get unreachableMessage () {
    return setupState.unreachable && !this.writeError ? this.cannotReach : ''
  }

  private get cannotReach (): string {
    return this.$t('app.muon.setup.reconnecting.unreachable', { name: this.name }).toString()
  }

  /** Start's claim got no answer: it is made again until one comes. A claim twice does no harm. */
  private claimAgain: ReturnType<typeof setTimeout> | null = null

  /** Posts a write, and says why it was refused. Resolves to whether it went through. */
  async write (path: string, body: Record<string, unknown> = {}, opts?: PostOptions): Promise<boolean> {
    if (this.busy) return false
    this.busy = true
    this.addressAdvice = null
    this.writeError = null
    try {
      const cursor = this.cursor
      const generation = this.generation
      let result: SetupResult | null = await this.client.post(path, body, opts)
      // The printer noted something of its own meanwhile (its clock, a renewal). On the same step the answer still holds.
      if (result?.error?.code === 'stale_rev' && this.cursor === cursor) {
        if (body.psk && generation !== this.generation) return false
        result = await this.client.post(path, body, opts)
      }
      // No answer: the next state says what happened.
      if (!result) return true
      if (result.ok) return true
      // Another device is at it, or the printer asks first: that has a card of its own.
      if (!setupState.gate) this.refusedResult(result)
      return false
    } catch (error) {
      this.refused(error)
      return false
    } finally {
      this.busy = false
    }
  }

  /**
   * The claim comes first: the printer then knows this page by name, on every write after it. The language goes with the
   * first thing the person sets (`withLanguage`), so that a page that is left before leaves the printer as it was, free
   * for any other device.
   */
  async start () {
    if (this.gone || this.busy || (this.screen !== 'S1' && this.screen !== 'S9w')) return
    if (this.claimAgain !== null) clearTimeout(this.claimAgain)
    this.claimAgain = null
    this.busy = true
    this.addressAdvice = null
    this.writeError = null
    try {
      const claimed = await this.client.claimDriver()
      if (!claimed) {
        this.writeError = this.cannotReach
        if (!this.gone) this.claimAgain = setTimeout(() => { this.claimAgain = null; this.start() }, POLL_INTERVAL_MS)
      } else if (!claimed.ok && !setupState.gate) this.refusedResult(claimed)
      // The clock and time zone: only this page knows the owner's (02 §5.4). Nothing waits for it.
      else if (claimed.ok) this.client.postClock()
    } catch (error) {
      this.refused(error, true)
    } finally {
      this.busy = false
    }
  }

  /** The first step, answered for the person before the one they chose. */
  async withLanguage (): Promise<boolean> {
    if (this.state?.steps.language.status !== 'pending') return true
    return this.write('language', { code: pageLanguageFor(this.state, this.languages, navigator.languages ?? [navigator.language], null) })
  }

  /** Ends the set-up, once: the printer then only waits for the first press of its knob. */
  async finish () {
    this.finishFailed = false
    if (!holdsSetup(setupState.state, setupState.local)) return
    // The write that brought the page here is still on its way back.
    if (this.busy) { this.finishNext = true; return }
    const sent = await this.write('finish')
    // It was let through but nothing came of it, or it was refused.
    if (!sent) this.finishFailed = true
    else setTimeout(() => { if (!this.gone && this.screen === 'S7f') this.finishFailed = true }, 15000)
  }

  private finishNext = false

  @Watch('busy')
  onBusy (busy: boolean) {
    if (busy || !this.finishNext) return
    this.finishNext = false
    if (this.screen === 'S7f') this.finish()
  }

  calibrateLater () {
    return this.write('skip', { step: 'ready' })
  }

  async join (n: SetupNetwork) {
    if (this.busy || this.checking || this.plainAsk) return
    if (this.needsPassword(n) && !validPsk(this.password)) {
      this.passwordError = this.word('extra.length')
      return
    }
    this.showPassword = false
    // A password this page cannot send encrypted: ask first, every time (KAN-12698).
    if (this.needsPassword(n) && this.client.sendsPlain?.()) {
      this.checking = true
      const generation = this.generation
      const blocked = browserForbidsPlain()
      const found = blocked ? 'match' : await this.whoIsThere()
      this.checking = false
      if (generation !== this.generation || this.screen !== 'S3') return
      if (found === 'mismatch') {
        this.clearPassword()
        this.writeError = this.notSent(found)
        return
      }
      this.plainAsk = { network: n, blocked, unconfirmed: found !== 'match' }
      return
    }
    await this.sendJoin(n)
  }

  cancelPlain () {
    this.clearPassword()
  }

  takeWay (way: string) {
    this.clearPassword()
    this.$emit('encrypted-way', way)
  }

  /** "Send anyway": this one join, once, if the address is still this printer's. */
  async sendPlainly () {
    const ask = this.plainAsk
    this.plainAsk = null
    if (!ask || ask.blocked) return
    const generation = this.generation
    this.checking = true
    const found = await this.whoIsThere()
    this.checking = false
    if (generation !== this.generation || this.screen !== 'S3') return
    if (found === 'mismatch' || (found !== 'match' && !ask.unconfirmed)) {
      this.clearPassword()
      this.writeError = this.notSent(found)
      return
    }
    await this.sendJoin(ask.network, { plainConfirmed: true })
  }

  private whoIsThere (): Promise<PrinterCheck> {
    return this.checkPrinter ? this.checkPrinter().catch(() => 'unknown' as const) : Promise.resolve('match')
  }

  private notSent (found: PrinterCheck): string {
    if (found === 'mismatch') return this.word('extra.changed')
    return this.word('extra.not_sent', { warning: unconfirmedText(this.name) })
  }

  private async sendJoin (n: SetupNetwork, opts?: PostOptions) {
    const generation = this.generation
    if (!await this.withLanguage() || generation !== this.generation || this.screen !== 'S3') return
    const psk = this.password
    this.clearPassword()
    const rev = this.state?.rev ?? null
    const sent = await this.write('network', {
      kind: 'wifi',
      ssid: n.ssid,
      hidden: false,
      security: n.security,
      ...(this.needsPassword(n) ? { psk } : {}),
      region: null,
      eap: null
    }, opts)
    // A printer that repeats the password in its refusal is not quoted.
    if (psk && this.writeError?.includes(psk)) this.writeError = this.word('extra.refused_key')
    if (sent) setLocal({ joinRev: rev })
  }

  async useCable () {
    if (!await this.withLanguage()) return
    const rev = this.state?.rev ?? null
    if (await this.write('network', { kind: 'ethernet' })) setLocal({ joinRev: rev })
  }

  cancelJoin () {
    return this.write('network/cancel', {}, { rev: false })
  }

  async skipNetwork () {
    if (!await this.withLanguage()) return
    if (await this.write('skip', { step: 'network' })) this.confirmSkip = false
  }

  pickRegion (event: Event) {
    this.regionPicked = (event.target as HTMLSelectElement).value
  }

  confirmRegion () {
    if (this.regionCountry) return this.write('region', { country: this.regionCountry })
  }

  /** Back to the list, with the same network open and its password field empty. */
  tryAgain () {
    const ssid = this.network.error?.detail?.ssid
    setLocal({ joinRev: null })
    if (typeof ssid === 'string') this.selected = ssid
    this.showPassword = false
  }

  chooseAnother () {
    setLocal({ joinRev: null })
    this.selected = null
    this.showPassword = false
  }

  acknowledge () {
    setLocal({ joinRev: null })
  }

  goBack () {
    if (this.previous) return this.write('goto', { step: this.previous })
  }

  saveName () {
    const name = this.nameDraft.trim()
    if (name) return this.write('name', { name })
  }

  async installUpdate () {
    const sent = await this.write('update', { action: 'install' })
    // Install restarts the printer: a Bluetooth link that drops after this is expected.
    if (sent) this.$emit('installing')
    return sent
  }

  updateLater () {
    return this.write('update', { action: 'later' })
  }

  chooseRemote (mode: RemoteMode) {
    return this.write('remote', { mode })
  }

  /** Back from the code: stop linking, and go back to the choice. */
  cancelLink () {
    return this.write('remote/cancel', {}, { rev: false })
  }

  skipReadyItem (item: string) {
    return this.write('ready', { action: 'skip', item })
  }
}

</script>

<style scoped>
.muon-setup-steps { display: contents; }
.muon-setup-steps > [role] { padding: 8px 16px; }
.muon-setup-steps a { color: var(--accent); }
.muon-setup-steps__join, form { padding: 24px 0 4px; }
.muon-setup-steps__join small { margin: 6px 0 16px; }
small, .scan, .optional { display: block; color: var(--muted); font-size: .875rem; font-weight: 400; }
.optional { margin-bottom: 12px; color: var(--accent); }
.scan, .region, .choice, .checks li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.scan, .region { flex-wrap: wrap; }
.region select, .choice > span { max-width: 100%; min-width: 0; }
.scan, .region, [role=radiogroup] { margin-top: 18px; }
.scan button, .checks button { color: var(--accent); min-height: 44px; }
button.choice {
  border-top: 1px solid var(--line);
  width: 100%;
  padding: 12px 6px;
  text-align: left;
  font-size: 1.125rem;
  font-weight: 500;
}
.choice small { margin-top: 4px; }
.choice[aria-pressed=true], .choice[aria-checked=true] { color: var(--accent); }
.choice[aria-checked=true]::after { content: '✓'; }
.choice i {
  flex: none;
  width: 20px;
  height: 16px;
  background: linear-gradient(to right, var(--accent) calc(var(--level) * 25%), var(--line) 0);
  clip-path: polygon(0 100%,0 75%,15% 75%,15% 100%,25% 100%,25% 50%,40% 50%,40% 100%,50% 100%,50% 25%,65% 25%,65% 100%,75% 100%,75% 0,90% 0,90% 100%);
}
.region select { color: inherit; background: var(--field); appearance: auto; padding: 10px; border-radius: 12px; min-width: 0; min-height: 48px; }
.region option { background: Canvas; color: CanvasText; }
.region-progress { margin-top: 24px; height: 4px; background: var(--line); }
.region-progress::after { content: ''; display: block; height: 100%; background: var(--accent); animation: region 8s linear both; }
@keyframes region { from { width: 0; } to { width: 100%; } }
.link-code { margin-block: 22px; font-size: clamp(32px, 10vw, 56px); font-variant-numeric: tabular-nums; letter-spacing: .12em; }
ul.checks { list-style: none; padding: 0; }
.checks li { justify-content: flex-start; flex-wrap: wrap; text-align: left; }
.checks li.is-next { color: var(--muted); }
.checks small { margin-left: auto; }
.checks .is-done, .checks .is-done ::v-deep .v-icon { color: var(--accent); }
</style>
