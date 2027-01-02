<template>
  <setup-frame
    :tid="page.tid"
    :line="line"
    :step="page.step"
    :display="displayMode"
    :amber="page.screen === 'wrong'"
    :position="steps.position"
    :entry="steps.entry || undefined"
    :view="steps.reconnecting || steps.lostFor >= 5 ? 'join' : page.view"
    :screen="page.screen"
    :name="steps.name"
    :ssid="steps.joiningSsid"
    :closable="!steps.pressStart"
    :close-tid="steps.closeTid"
    :suspended="!!steps.plainAsk"
    :unreachable="steps.unreachableMessage"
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
        v-if="steps.writeError && steps.screen !== 'S7f'"
        role="alert"
        data-tid="write-error"
      >
        {{ steps.writeError }}
      </div>
      <template v-if="steps.screen === 'S3'">
        <div
          v-if="steps.selectedNetwork"
          class="muon-setup-steps__join"
        >
          <template v-if="steps.needsPassword(steps.selectedNetwork)">
            <v-text-field
              v-model="password"
              v-bind="keyField(steps.showPassword, steps.selectedNetwork.ssid)"
              enterkeyhint="go"
              dense
              outlined
              hide-details="auto"
              :error-messages="steps.passwordError"
              :readonly="steps.busy || steps.checking || !!steps.plainAsk"
              data-tid="wifi-key"
              @keydown.enter="acceptEnter($event) && steps.password && steps.join(steps.selectedNetwork)"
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
              :disabled="steps.busy || (steps.needsPassword(steps.selectedNetwork) && !steps.password)"
              data-tid="wifi-connect"
              @click="steps.join(steps.selectedNetwork)"
            >
              {{ word('wifi.join') }}
            </button>
          </div>
        </div>
        <div class="scan">
          <span>{{ steps.scanning ? word('wifi.looking') : word(steps.networks.length === 1 ? 'extra.one' : 'extra.nearby', { n: steps.networks.length }) }}</span>
          <button
            :disabled="steps.scanning"
            data-tid="wifi-scan"
            @click="steps.scan(true)"
          >
            {{ word('wifi.scan') }}
          </button>
        </div>
        <div
          v-if="steps.cable"
          class="scan"
        >
          {{ word('wifi.cable', { cable: steps.cable }) }}
          <button
            :disabled="steps.busy"
            data-tid="wifi-cable"
            @click="steps.useCable"
          >
            {{ word('wifi.use_cable') }}
          </button>
        </div>
        <div
          v-if="steps.scanError"
          role="alert"
          data-tid="wifi-scan-error"
        >
          {{ steps.scanError }}
        </div>
        <div
          v-else-if="!steps.scanning && !steps.networks.length"
          class="note"
          data-tid="wifi-none"
        >
          {{ word('wifi.nothing') }}
        </div>
        <button
          v-for="n in steps.networks"
          :key="n.ssid"
          type="button"
          class="choice"
          :disabled="!!unusable(n) || steps.busy"
          :aria-pressed="steps.selected === n.ssid ? 'true' : 'false'"
          :data-tid="`wifi-${n.ssid}`"
          @click="steps.choose(n)"
        >
          <span>{{ n.ssid }}<small>{{ unusable(n) || networkMeta(n) }}</small></span>
          <i
            :style="{ '--level': Math.ceil(n.signal / 25) }"
            aria-hidden="true"
          />
        </button>
        <plain-send-dialog
          v-if="steps.plainAsk"
          :printer="steps.name"
          :ways="steps.encryptedWays"
          :blocked="steps.plainAsk.blocked"
          :unconfirmed="steps.plainAsk.unconfirmed"
          @way="steps.takeWay"
          @send="steps.sendPlainly"
          @cancel="steps.cancelPlain"
        />
      </template>
      <template v-else-if="steps.screen === 'S4'">
        <div
          v-if="steps.applying"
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
      <template v-else-if="steps.screen === 'S4r'">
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
            {{ word('joined.sub', { ssid: steps.network.ssid || word('extra.network') }) }}
          </div>
          <div class="note">
            {{ steps.network.addresses.join(', ') }}<template v-if="steps.network.hostname_local">
              · {{ steps.network.hostname_local }}
            </template>
          </div>
          <div
            v-if="steps.network.internet === false"
            class="note"
          >
            {{ word('joined.no_internet') }}
          </div>
          <div
            v-if="steps.network.internet === 'portal'"
            role="alert"
          >
            {{ word('joined.portal', { ssid: steps.network.ssid }) }}
          </div>
          <template v-if="!steps.network.region_confirmed">
            <div
              v-if="!countries.length"
              class="note"
            >
              {{ word('region.line', { country: countryName(steps.regionCountry) }) }}
            </div>
            <label
              v-else
              class="region"
            >
              {{ word('region.label') }}
              <select
                :value="steps.regionCountry || ''"
                data-tid="region-pick"
                @change="steps.pickRegion"
              >
                <option
                  v-if="!steps.regionCountry"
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
              v-if="steps.network.region_error"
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
      <template v-else-if="steps.screen === 'S5'">
        <form
          v-if="steps.cursor === 'name'"
          @submit.prevent="steps.saveName"
        >
          <v-text-field
            v-model="nameDraft"
            :label="word('name.label')"
            autocomplete="off"
            outlined
            dense
            hide-details="auto"
            :placeholder="steps.state ? steps.state.steps.name.derived : ''"
            data-tid="name-field"
          />
        </form>
        <template v-else-if="steps.cursor === 'update'">
          <div
            v-if="steps.overBluetooth && update.available"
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
              :aria-checked="steps.remoteChoice === option.mode ? 'true' : 'false'"
              :disabled="!!option.disabled || steps.busy"
              :data-tid="`remote-${option.mode}`"
              @click="choose(option.mode)"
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
        v-else-if="steps.screen === 'S5u'"
        :indeterminate="updateProgress === null"
        :value="updateProgress === null ? 0 : updateProgress"
        :aria-label="page.title"
        rounded
        data-tid="update-progress"
      />
      <template v-else-if="steps.screen === 'S6'">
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
        v-else-if="steps.screen === 'S7'"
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
            :disabled="steps.busy"
            :data-tid="`ready-skip-${item.id}`"
            @click="steps.skipReadyItem(item.id)"
          >
            {{ word('link.skip') }}
          </button>
        </li>
      </ul>
      <template v-else-if="steps.screen === 'S7f'">
        <v-progress-circular
          v-if="!steps.finishFailed"
          indeterminate
          size="20"
          width="2"
        />
        <div
          v-else
          role="alert"
          data-tid="write-error"
        >
          {{ steps.writeError || word('finishing.failed') }}
        </div>
      </template>
      <template v-else-if="steps.screen === 'S8' || steps.screen === 'S10'">
        <div
          v-if="checksLeft"
          class="note"
        >
          {{ word('done.checks_left') }}
        </div>
        <div
          v-if="!steps.overBluetooth && steps.network.ssid && steps.screen === 'S8'"
          class="note"
          data-tid="setup-back-to-wifi"
        >
          {{ word('done.back_to_wifi', { ssid: steps.network.ssid }) }}
        </div>
        <slot name="done-note" />
      </template>
    </template>
    <template #main>
      <button
        v-if="steps.screen === 'S3' && !steps.selectedNetwork"
        disabled
        data-tid="wifi-connect"
      >
        {{ word('wifi.join') }}
      </button>
      <template v-else-if="steps.screen === 'S4r'">
        <button
          v-if="joinError"
          data-tid="join-retry"
          @click="steps.tryAgain"
        >
          {{ word('wifi.again') }}
        </button>
        <button
          v-else-if="!steps.network.region_confirmed"
          :disabled="steps.busy || steps.applying || !steps.regionCountry"
          data-tid="region-confirm"
          @click="steps.confirmRegion"
        >
          {{ word('region.confirm') }}
        </button>
        <button
          v-else
          data-tid="join-continue"
          @click="steps.acknowledge"
        >
          {{ word('joined.continue') }}
        </button>
      </template>
      <template v-else-if="steps.screen === 'S5'">
        <button
          v-if="steps.cursor === 'name'"
          :disabled="steps.busy || !steps.nameDraft.trim()"
          data-tid="name-save"
          @click="steps.saveName"
        >
          {{ word('name.continue') }}
        </button>
        <button
          v-else-if="steps.cursor === 'update'"
          :disabled="steps.busy"
          data-tid="update-go"
          @click="update.available ? steps.installUpdate() : steps.updateLater()"
        >
          {{ word(update.available ? 'update.install' : 'name.continue') }}
        </button>
        <button
          v-else
          :disabled="steps.busy || !steps.remoteChoice || remoteBlocked"
          data-tid="remote-continue"
          @click="steps.remoteChoice && steps.chooseRemote(steps.remoteChoice)"
        >
          {{ word('name.continue') }}
        </button>
      </template>
      <button
        v-else-if="steps.screen === 'S6' && link && link.phase === 'failed'"
        :disabled="steps.busy"
        data-tid="link-retry"
        @click="steps.chooseRemote('cloud')"
      >
        {{ word('gate.again') }}
      </button>
      <button
        v-else-if="steps.screen === 'S7f' && steps.finishFailed"
        :disabled="steps.busy"
        data-tid="setup-finish-again"
        @click="steps.finish"
      >
        {{ word('finishing.again') }}
      </button>
      <slot
        v-else-if="steps.screen === 'S8' || steps.screen === 'S10'"
        name="done"
      />
    </template>
    <template #quiet>
      <template v-if="steps.screen === 'S3'">
        <button
          v-if="!steps.confirmSkip"
          data-tid="wifi-skip"
          @click="ask(true)"
        >
          {{ word('wifi.skip') }}
        </button>
        <div
          v-else
          data-tid="wifi-skip-confirm"
        >
          {{ word('wifi.skip_ask') }}
          <button @click="ask(false)">
            {{ word('wifi.keep') }}
          </button>
          <button
            :disabled="steps.busy"
            data-tid="wifi-skip-yes"
            @click="steps.skipNetwork"
          >
            {{ word('wifi.skip_yes') }}
          </button>
        </div>
      </template>
      <button
        v-else-if="steps.screen === 'S4' && steps.state?.op?.kind === 'join'"
        :disabled="steps.busy"
        data-tid="join-cancel"
        @click="steps.cancelJoin"
      >
        {{ word('joining.cancel') }}
      </button>
      <button
        v-else-if="steps.screen === 'S4r' && joinError"
        data-tid="join-another"
        @click="steps.chooseAnother"
      >
        {{ word('wifi.other') }}
      </button>
      <button
        v-else-if="steps.screen === 'S5' && steps.cursor === 'update' && update.available"
        :disabled="steps.busy"
        data-tid="update-later"
        @click="steps.updateLater"
      >
        {{ word('update.later') }}
      </button>
      <button
        v-else-if="page.screen === 'account' || steps.screen === 'S6'"
        :disabled="steps.busy"
        data-tid="remote-skip"
        @click="steps.chooseRemote('later')"
      >
        {{ word(steps.screen === 'S6' ? 'link.skip' : 'account.not_now') }}
      </button>
      <button
        v-else-if="steps.screen === 'S7'"
        :disabled="steps.busy"
        data-tid="ready-later"
        @click="steps.calibrateLater"
      >
        {{ word('calibration.later') }}
      </button>
      <button
        v-if="(steps.screen === 'S5' || steps.screen === 'S7') && steps.previous"
        :disabled="steps.busy"
        data-tid="setup-back"
        @click="steps.goBack"
      >
        {{ word('name.back') }}
      </button>
      <button
        v-if="steps.screen === 'S6'"
        :disabled="steps.busy"
        data-tid="link-cancel"
        @click="steps.cancelLink"
      >
        {{ word('name.back') }}
      </button>
    </template>
  </setup-frame>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { acceptEnter, keyField } from '@/components/widgets/wifi/keyField'
import PlainSendDialog from '@/components/widgets/wifi/PlainSendDialog.vue'
import WifiEye from '@/components/widgets/wifi/WifiEye.vue'
import { joinErrorCopy } from '@/services/muon-setup/wifiCopy'
import type { SetupNetwork, SetupState, LinkState } from '@/services/muon-setup/types'
import type SetupWifiSteps from './SetupWifiSteps.vue'
import type { View } from './stage'
import SetupFrame from './SetupFrame.vue'

const JOIN_PHASES = ['saving', 'associating', 'authenticating', 'dhcp', 'internet_check', 'update_check']

const READY_ITEMS = ['transport_clips', 'self_test', 'load_filament']

// The controller keeps drafts and requests across interruptions. This view only presents the current step.
@Component({ components: { SetupFrame, WifiEye, PlainSendDialog } })
export default class SetupWalk extends Vue {
  @Prop({ type: Object, required: true }) readonly steps!: SetupWifiSteps
  acceptEnter = acceptEnter
  keyField = keyField

  get word () { return this.steps.word }
  get password () { return this.steps.password }
  set password (value: string) { this.steps.password = value }
  get showPassword () { return this.steps.showPassword }
  set showPassword (value: boolean) { this.steps.showPassword = value }
  get nameDraft () { return this.steps.nameDraft }
  set nameDraft (value: string) { this.steps.nameDraft = value }
  choose (mode: 'cloud' | 'local') { this.steps.remoteChoice = mode }
  ask (confirm: boolean) { this.steps.confirmSkip = confirm }

  get page () {
    const show = (screen: string, view: View, step: number, title: string, sub = '', tid?: string) =>
      ({ screen, view, step, title, sub, tid })
    switch (this.steps.screen) {
      case 'S3': return this.steps.selectedNetwork
        ? show('key', 'pass', 2, this.steps.selectedNetwork.ssid)
        : show('wifi', 'wifi', 2, this.word('wifi.title'))
      case 'S4': return this.steps.applying
        ? show('region', 'region', 2, this.word('region.title'), this.word(this.steps.overBluetooth ? 'region.sub' : 'extra.radio'))
        : show('joining', 'join', 2, this.word('joining.title', { ssid: this.steps.joiningSsid }), this.word('joining.sub'))
      case 'S4r':
        if (this.joinError) return show('wrong', 'join', 2, this.word('wifi.failed_title'), String(this.steps.network.error?.detail?.ssid ?? this.steps.joiningSsid))
        return show(this.steps.network.region_confirmed ? 'joined' : 'country', 'joined', 2, this.word('joined.title'))
      case 'S5':
        if (this.steps.cursor === 'name') return show('name', 'name', 3, this.word('name.title'), this.word('name.sub'))
        if (this.steps.cursor === 'update') {
          return show('update', 'pass', 3, this.word(this.update.available ? 'update.title' : 'update.current'),
            this.word(this.update.available ? 'extra.available' : 'extra.version', { current: this.update.current, available: this.update.available }))
        }
        return show('account', 'account', 4, this.word('account.title'), this.word('account.sub'))
      case 'S5u': return show('install', 'pass', 3, this.word('update.updating'), this.word('update.keep_on'))
      case 'S6': return show('link-' + (this.link?.phase || 'waiting'), 'account', 4, this.word('link.title'), this.linkSub)
      case 'S7': return show('calibration', 'hot', 4, this.word('calibration.title'), this.word('calibration.sub'))
      case 'S7f': return show('finishing', 'dark', 4, this.word('finishing.title'), this.steps.finishFailed ? '' : this.word('finishing.sub'), 'setup-finishing')
      case 'S8':
      case 'S10': return show('ready', 'ready', 5, this.steps.name, this.word('done.ready'))
      default: return this.steps.page
    }
  }

  get displayMode () {
    if (this.page.screen === 'wrong' || this.page.screen === 'online') return 'idle'
    if (['update', 'install', 'calibration', 'finishing'].includes(this.page.screen)) return 'name'
    return undefined
  }

  get line () {
    if (this.steps.applying || this.page.view === 'wifi') return 0
    if (this.page.view === 'join') return 0.74
    return this.page.view === 'joined' ? 1 : null
  }

  get update (): SetupState['steps']['update'] {
    return this.steps.state?.steps.update ?? { status: 'pending', current: '', available: null, error: null }
  }

  get updateProgress (): number | null {
    const progress = this.steps.state?.op?.kind === 'update_install' ? this.steps.state.op.progress : null
    return typeof progress === 'number' ? progress : null
  }

  /** How long this screen has been up, in seconds. */
  get here (): number {
    return Math.max(0, (this.steps.now - this.steps.since) / 1000)
  }

  /** The first calibration was left for later. */
  get checksLeft (): boolean {
    return this.steps.state?.steps?.ready?.status === 'skipped'
  }

  get remote (): SetupState['steps']['remote'] {
    return this.steps.state?.steps.remote ?? { status: 'pending', mode: null, link: null, error: null }
  }

  get link (): LinkState | null {
    return this.remote.link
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

  get checklist () {
    const op = this.steps.state?.op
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
    const error = this.steps.network.error
    if (!error || error.code === 'portal_required') return null
    const ssid = String(error.detail?.ssid ?? this.steps.network.ssid ?? this.word('extra.network'))
    return error.code === 'wrong_password' ? this.word('wifi.wrong') : joinErrorCopy(error, this.steps.name, ssid)
  }

  unusable (n: SetupNetwork): string | null {
    if (!n.supported || n.security === 'wep') return this.word('extra.unsupported')
    if (n.security === 'enterprise') return this.word('extra.enterprise')
    if (!n.channel_permitted) return this.word('extra.channel')
    return null
  }

  networkMeta (n: SetupNetwork): string {
    const parts = [`${n.signal}%`, n.band ? `${n.band} GHz` : '']
    if (this.steps.needsPassword(n)) parts.unshift(this.word('extra.secured'))
    if (n.saved) parts.push(this.word('extra.saved'))
    return parts.filter(Boolean).join(' · ')
  }

  /** The selected option is one the printer can't do right now. */
  get remoteBlocked (): boolean {
    return this.steps.remoteChoice === 'cloud' && !!this.steps.cloudBlocked
  }

  get remoteOptions () {
    return [
      {
        mode: 'cloud' as const,
        title: this.word('extra.cloud'),
        detail: this.word('extra.cloud_detail'),
        disabled: this.steps.cloudBlocked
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

  get readyItems () {
    const manifest = this.steps.readyManifest as Array<{ id?: string, required?: boolean }>
    // Until the manifest has loaded, nothing counts as optional.
    const required = new Set(manifest.length ? manifest.filter(i => i.required).map(i => i.id) : this.steps.state?.steps.ready.items.map(i => i.id))
    const running = this.steps.state?.op?.kind === 'ready_item' ? this.steps.state.op.item : null
    return (this.steps.state?.steps.ready.items ?? [])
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

  get countries (): Array<{ code: string, name: string }> {
    return (this.steps.regionOptions?.countries ?? [])
      .map(code => ({ code, name: this.countryName(code) }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  get regionError (): string {
    const code = this.steps.network.region_error?.code
    if (code === 'region_busy') return this.word('extra.busy')
    if (code === 'needs_reregistration') return this.word('extra.registration')
    return this.word('extra.region_error')
  }

  countryName (code: string | null): string {
    if (!code) return this.word('extra.undetected')
    try {
      return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code
    } catch {
      return code
    }
  }
}
</script>

<style>
:root { --setup-walk: 1; }
</style>

<style scoped>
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
