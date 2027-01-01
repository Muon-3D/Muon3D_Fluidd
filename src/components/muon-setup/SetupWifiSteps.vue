<template>
  <div class="muon-setup-steps">
    <div
      v-if="addressAdvice"
      role="alert"
    >
      {{ addressAdvice }}
      <a
        v-if="onHotspot"
        class="lib-btn lib-btn--pri"
        href="http://10.42.0.1/setup"
      >{{ $t('app.muon.setup.start.open') }}</a>
    </div>
    <p
      v-if="lostFor >= 5"
      class="muon-setup-steps__muted"
      role="status"
      data-tid="setup-reconnecting"
    >
      {{ $t('app.muon.setup.reconnecting.title', { name }) }}
      <template v-if="lostFor >= 15">
        {{ $t('app.muon.setup.reconnecting.check_screen', { name, ssid: hotspotSsid }) }}
      </template>
    </p>
    <!-- No answer, or only a gateway's: the page keeps asking, and goes on when the printer answers. -->
    <p
      v-if="unreachable && !writeError && !connectingFrame"
      class="muon-setup-steps__muted"
      role="status"
      data-tid="setup-unreachable"
    >
      {{ $t('app.muon.setup.reconnecting.unreachable', { name }) }}
    </p>
    <!-- The printer answered, but its software has no set-up (a 404): say so, as /setup does. -->
    <setup-step-card
      v-if="unavailable"
      :flat="overBluetooth"
      title="This printer can't be set up from a phone yet."
      data-tid="setup-unavailable"
    >
      <p class="muon-setup-steps__muted">
        Its software is older than phone setup. Finish setting it up on its screen, or open its page.
      </p>
      <a
        class="muon-setup-steps__link"
        :href="printerPageUrl"
        data-tid="setup-unavailable-open"
      >Open the printer's page</a>
      <button
        type="button"
        class="lib-btn"
        data-tid="setup-unavailable-again"
        @click="client.get()"
      >
        {{ $t('app.muon.setup.gate.again') }}
      </button>
    </setup-step-card>

    <setup-frame
      v-else-if="connectingFrame"
      view="search"
      tid="setup-connecting"
      :close-tid="overBluetooth ? 'ble-setup-close' : undefined"
      @close="$emit('close')"
    >
      <template #title>
        {{ $t('app.muon.stage.connecting.title') }}
      </template>
      <template
        v-if="waitedLong"
        #sub
      >
        {{ state?.hotspot?.ssid ? $t('app.muon.stage.connecting.stay_on_wifi', { ssid: hotspotSsid }) : $t('app.muon.stage.same_network') }}
      </template>
      <template
        v-if="unreachable && !writeError"
        #body
      >
        <div
          role="status"
          class="note"
          data-tid="setup-unreachable"
        >
          {{ $t('app.muon.setup.reconnecting.unreachable', { name }) }}
        </div>
      </template>
      <template
        v-if="waitedLong"
        #main
      >
        <button
          data-tid="setup-connecting-again"
          @click="client.get()"
        >
          {{ $t('app.muon.stage.gate.again') }}
        </button>
      </template>
    </setup-frame>
    <!-- S0 Connecting: nothing heard from the printer yet (never the S9 card below) -->
    <setup-step-card
      v-else-if="screen === 'S0'"
      :flat="overBluetooth"
      title="Connecting to your printer…"
      :sub="waitedLong ? waitedHint : ''"
      data-tid="setup-connecting"
    >
      <v-progress-circular
        indeterminate
        size="20"
        width="2"
      />
      <template
        v-if="waitedLong"
        #footer
      >
        <app-btn
          color="primary"
          data-tid="setup-connecting-again"
          @click="client.get()"
        >
          {{ $t('app.muon.setup.gate.again') }}
        </app-btn>
      </template>
    </setup-step-card>

    <!-- The printer has not let this page set it up. -->
    <setup-gate-card
      v-else-if="screen === 'S9w' && gate"
      :gate="gate"
      :staged="framed"
      :close-tid="overBluetooth ? 'ble-setup-close' : undefined"
      :body="pressStart && gate.kind === 'held' ? freeWords : ''"
      :name="name"
      :flat="overBluetooth"
      :busy="busy"
      @close="$emit('close')"
      @again="start"
    />

    <setup-frame
      v-else-if="framed && screen === 'S1'"
      view="find"
      :name="name"
      :step="overBluetooth ? 2 : 0"
      :close-tid="overBluetooth ? 'ble-setup-close' : undefined"
      @close="$emit('close')"
    >
      <template #title>
        {{ $t('app.muon.stage.start.title') }}
      </template>
      <template #sub>
        {{ display }}
      </template>
      <template
        v-if="writeError"
        #body
      >
        <div role="alert">
          {{ writeError }}
        </div>
      </template>
      <template #main>
        <button
          :disabled="busy"
          data-tid="setup-start"
          @click="start"
        >
          {{ $t('app.muon.new_printer.start') }}
        </button>
      </template>
    </setup-frame>
    <!-- S1 Start (05 §3) -->
    <setup-step-card
      v-else-if="screen === 'S1'"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      :title="`Set up ${display}`"
      sub="About three minutes. Keep this page open until it says you're done."
    >
      <p
        v-if="overBluetooth"
        class="muon-setup-steps__lede"
      >
        This computer stays on its own network and talks to {{ name }} over
        Bluetooth until {{ name }} is on Wi-Fi too.
      </p>
      <ol class="muon-setup-steps__plan">
        <li>Wi-Fi</li>
        <li>Name and updates</li>
        <li>Your account, if you want remote access</li>
        <li>Last steps at the printer</li>
      </ol>
      <p
        v-if="writeError"
        class="muon-setup-steps__error"
      >
        {{ writeError }}
      </p>
      <template #footer>
        <app-btn
          color="primary"
          :loading="busy"
          data-tid="setup-start"
          @click="start"
        >
          Start
        </app-btn>
      </template>
    </setup-step-card>

    <!-- S3 Wi-Fi: the chosen network opens its password field in place -->
    <setup-step-card
      v-else-if="screen === 'S3'"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      title="Choose Wi-Fi"
      :sub="`${name} uses it to take prints and fetch updates.`"
    >
      <div class="muon-setup-steps__head">
        <span class="muon-setup-steps__muted">
          {{ scanning ? 'Looking for networks…' : networks.length === 1 ? '1 network nearby' : `${networks.length} networks nearby` }}
        </span>
        <v-btn
          small
          text
          :loading="scanning"
          data-tid="wifi-scan"
          @click="scan(true)"
        >
          Scan again
        </v-btn>
      </div>

      <div
        v-if="cable"
        class="muon-setup-steps__network is-card"
      >
        <span class="muon-setup-steps__network-name">Connected by cable · {{ cable }}</span>
        <v-btn
          small
          text
          :disabled="busy"
          data-tid="wifi-cable"
          @click="useCable"
        >
          Use this connection
        </v-btn>
      </div>

      <p
        v-if="scanError"
        class="muon-setup-steps__error"
        data-tid="wifi-scan-error"
      >
        {{ scanError }}
      </p>
      <p
        v-else-if="!scanning && !networks.length"
        class="muon-setup-steps__muted"
        data-tid="wifi-none"
      >
        {{ name }} can't see any Wi-Fi networks. Scan again, or move it closer to the router.
      </p>

      <div
        v-for="n in networks"
        :key="n.ssid"
        class="muon-setup-steps__network"
        :class="{ 'is-open': selected === n.ssid, 'is-disabled': !!unusable(n) }"
      >
        <button
          type="button"
          class="muon-setup-steps__network-row"
          :disabled="!!unusable(n) || busy"
          :aria-pressed="selected === n.ssid ? 'true' : 'false'"
          :data-tid="`wifi-${n.ssid}`"
          @click="choose(n)"
        >
          <span class="muon-setup-steps__network-name">{{ n.ssid }}</span>
          <span class="muon-setup-steps__network-meta">
            {{ unusable(n) || networkMeta(n) }}
          </span>
        </button>
        <div
          v-if="selected === n.ssid"
          class="muon-setup-steps__join"
        >
          <div
            v-if="needsPassword(n)"
            class="muon-setup-steps__key"
          >
            <v-text-field
              v-model="password"
              v-bind="keyField(showPassword, n.ssid)"
              enterkeyhint="go"
              dense
              outlined
              hide-details="auto"
              :error-messages="passwordError"
              :readonly="busy || checking || !!plainAsk"
              data-tid="wifi-key"
              @keydown.enter="acceptEnter($event) && password && join(n)"
            >
              <template #append>
                <wifi-eye v-model="showPassword" />
              </template>
            </v-text-field>
            <small>{{ $t('app.wifi.key_hint') }}</small>
          </div>
          <app-btn
            color="primary"
            type="button"
            :loading="busy"
            :disabled="needsPassword(n) && !password"
            data-tid="wifi-connect"
            @click="join(n)"
          >
            Connect and continue
          </app-btn>
        </div>
      </div>

      <p
        v-if="writeError"
        class="muon-setup-steps__error"
        data-tid="write-error"
      >
        {{ writeError }}
      </p>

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

      <div
        v-if="confirmSkip"
        class="muon-setup-steps__confirm"
        data-tid="wifi-skip-confirm"
      >
        <p>{{ name }} will stay offline. You can connect it later from its screen.</p>
        <v-btn
          small
          text
          @click="confirmSkip = false"
        >
          Keep Wi-Fi
        </v-btn>
        <v-btn
          small
          text
          color="primary"
          :loading="busy"
          data-tid="wifi-skip-yes"
          @click="skipNetwork"
        >
          Skip Wi-Fi
        </v-btn>
      </div>

      <template #footer>
        <v-btn
          v-if="!confirmSkip"
          text
          data-tid="wifi-skip"
          @click="confirmSkip = true"
        >
          Skip for now
        </v-btn>
        <!-- Once a row is open its own Connect takes over: one tab stop, not two. -->
        <app-btn
          v-if="!selectedNetwork"
          color="primary"
          disabled
          data-tid="wifi-connect"
        >
          Connect and continue
        </app-btn>
      </template>
    </setup-step-card>

    <!-- S4 Joining -->
    <setup-step-card
      v-else-if="screen === 'S4'"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      :title="`Joining ${joiningSsid}`"
      sub="This takes up to a minute."
    >
      <ul class="muon-setup-steps__checklist">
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
          <span>{{ item.label }}</span>
        </li>
      </ul>
      <p
        v-if="here >= 60"
        class="muon-setup-steps__muted"
        role="status"
        data-tid="join-late"
      >
        {{ $t('app.muon.setup.join_late', { name }) }}
      </p>
      <template
        v-if="state && state.op && state.op.kind === 'join'"
        #footer
      >
        <v-btn
          text
          :loading="busy"
          data-tid="join-cancel"
          @click="cancelJoin"
        >
          Cancel
        </v-btn>
      </template>
    </setup-step-card>

    <!-- S4r Result: the join failed -->
    <setup-step-card
      v-else-if="screen === 'S4r' && state && joinError"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      title="Wi-Fi didn't connect"
    >
      <p
        class="muon-setup-steps__error"
        data-tid="join-error"
      >
        {{ joinError }}
      </p>
      <template #footer>
        <v-btn
          text
          data-tid="join-another"
          @click="chooseAnother"
        >
          Choose another network
        </v-btn>
        <app-btn
          color="primary"
          data-tid="join-retry"
          @click="tryAgain"
        >
          Try again
        </app-btn>
      </template>
    </setup-step-card>

    <!-- S4r Result: joined, and the region line (§3.1) -->
    <setup-step-card
      v-else-if="screen === 'S4r' && state"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      title="Wi-Fi connected"
    >
      <p
        class="muon-setup-steps__done"
        data-tid="join-done"
      >
        {{ name }} is on {{ network.ssid || 'the network' }}
      </p>
      <p class="muon-setup-steps__muted">
        {{ network.addresses.join(', ') }}<template v-if="network.hostname_local">
          · {{ network.hostname_local }}
        </template>
      </p>
      <p
        v-if="network.internet === false"
        class="muon-setup-steps__muted"
      >
        No internet. Printing over the network works; updates and remote access are off.
      </p>
      <p
        v-if="network.internet === 'portal'"
        class="muon-setup-steps__error"
      >
        {{ network.ssid }} needs a sign-in page, which a printer can't complete. Printing over this
        network works, but updates and remote access won't.
      </p>
      <template v-if="!network.region_confirmed">
        <p
          v-if="!countries.length"
          class="muon-setup-steps__region"
        >
          Region: <strong>{{ countryName(regionCountry) }}</strong>
        </p>
        <label
          v-else
          class="muon-setup-steps__region"
        >
          {{ $t('app.muon.setup.region.label') }}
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
        <p
          v-if="network.region_error"
          class="muon-setup-steps__error"
        >
          {{ regionError }}
        </p>
        <p class="muon-setup-steps__muted">
          {{ countries.length ? $t('app.muon.setup.region.pick') : `To choose another region, use ${name}'s screen.` }}
        </p>
      </template>
      <template #footer>
        <app-btn
          v-if="!network.region_confirmed"
          color="primary"
          :loading="busy || !!(state.op && state.op.kind === 'region_apply')"
          :disabled="!regionCountry"
          data-tid="region-confirm"
          @click="confirmRegion"
        >
          Confirm
        </app-btn>
        <app-btn
          v-else
          color="primary"
          data-tid="join-continue"
          @click="acknowledge"
        >
          Continue
        </app-btn>
      </template>
    </setup-step-card>

    <!-- S5 Name -->
    <setup-step-card
      v-else-if="screen === 'S5' && cursor === 'name'"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      title="Name your printer"
      sub="It shows up with this name in Control and on your network."
    >
      <form @submit.prevent="saveName">
        <v-text-field
          v-model="nameDraft"
          label="Printer name"
          autocomplete="off"
          outlined
          dense
          hide-details="auto"
          :placeholder="state ? state.steps.name.derived : ''"
          data-tid="name-field"
        />
      </form>
      <p
        v-if="writeError"
        class="muon-setup-steps__error"
        data-tid="write-error"
      >
        {{ writeError }}
      </p>
      <template #footer>
        <v-btn
          v-if="previous"
          text
          class="setup-step__back"
          :disabled="busy"
          data-tid="setup-back"
          @click="goBack"
        >
          Back
        </v-btn>
        <app-btn
          color="primary"
          :loading="busy"
          :disabled="!nameDraft.trim()"
          data-tid="name-save"
          @click="saveName"
        >
          Continue
        </app-btn>
      </template>
    </setup-step-card>

    <!-- S5 Updates -->
    <setup-step-card
      v-else-if="screen === 'S5' && cursor === 'update' && state"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      :title="update.available ? 'Update available' : `${name} is up to date`"
      :sub="update.available
        ? `${name} runs ${update.current}. ${update.available} is ready to install; it takes a few minutes.`
        : `${name} runs ${update.current}.`"
    >
      <p
        v-if="overBluetooth && update.available"
        class="muon-setup-steps__muted"
        data-tid="update-ble-warning"
      >
        {{ name }} restarts to install this, and the Bluetooth link will drop. Setup carries on at the
        printer, or reconnect once it has restarted.
      </p>
      <p
        v-if="update.error"
        class="muon-setup-steps__error"
        data-tid="update-error"
      >
        {{ name }} couldn't install the update. You can try again, or update later from Settings.
      </p>
      <p
        v-if="writeError"
        class="muon-setup-steps__error"
        data-tid="write-error"
      >
        {{ writeError }}
      </p>
      <template #footer>
        <v-btn
          v-if="previous"
          text
          class="setup-step__back"
          :disabled="busy"
          data-tid="setup-back"
          @click="goBack"
        >
          Back
        </v-btn>
        <v-btn
          v-if="update.available"
          text
          :disabled="busy"
          data-tid="update-later"
          @click="updateLater"
        >
          Later
        </v-btn>
        <app-btn
          color="primary"
          :loading="busy"
          data-tid="update-go"
          @click="update.available ? installUpdate() : updateLater()"
        >
          {{ update.available ? 'Install update' : 'Continue' }}
        </app-btn>
      </template>
    </setup-step-card>

    <!-- S5 Your account (remote access) -->
    <setup-step-card
      v-else-if="screen === 'S5' && state"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      title="Your account"
      :sub="`Link ${name} to your Muon3D account to watch and print from anywhere.`"
    >
      <div
        class="muon-setup-steps__choices"
        role="radiogroup"
        aria-label="Remote access"
      >
        <button
          v-for="option in remoteOptions"
          :key="option.mode"
          type="button"
          role="radio"
          class="muon-setup-steps__network muon-setup-steps__network-row"
          :class="{ 'is-open': remoteChoice === option.mode, 'is-disabled': !!option.disabled }"
          :aria-checked="remoteChoice === option.mode ? 'true' : 'false'"
          :disabled="!!option.disabled || busy"
          :data-tid="`remote-${option.mode}`"
          @click="remoteChoice = option.mode"
        >
          <span class="muon-setup-steps__network-name">{{ option.title }}</span>
          <span class="muon-setup-steps__network-meta">{{ option.disabled || option.detail }}</span>
        </button>
      </div>
      <p
        v-if="remote.error"
        class="muon-setup-steps__error"
        data-tid="remote-error"
      >
        {{ remoteError }}
      </p>
      <p
        v-if="writeError"
        class="muon-setup-steps__error"
        data-tid="write-error"
      >
        {{ writeError }}
      </p>
      <template #footer>
        <v-btn
          v-if="previous"
          text
          class="setup-step__back"
          :disabled="busy"
          data-tid="setup-back"
          @click="goBack"
        >
          Back
        </v-btn>
        <v-btn
          text
          :disabled="busy"
          data-tid="remote-skip"
          @click="chooseRemote('later')"
        >
          Skip for now
        </v-btn>
        <app-btn
          color="primary"
          :loading="busy"
          :disabled="!remoteChoice || remoteBlocked"
          data-tid="remote-continue"
          @click="remoteChoice && chooseRemote(remoteChoice)"
        >
          Continue
        </app-btn>
      </template>
    </setup-step-card>

    <!-- S5u Installing the update -->
    <setup-step-card
      v-else-if="screen === 'S5u'"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      :title="`Updating ${name}`"
      sub="Keep it switched on. It restarts when it's done, and this page carries on."
    >
      <v-progress-linear
        :indeterminate="updateProgress === null"
        :value="updateProgress === null ? 0 : updateProgress"
        rounded
        data-tid="update-progress"
      />
    </setup-step-card>

    <!-- S6 Linking with a code -->
    <setup-step-card
      v-else-if="screen === 'S6'"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      :title="`Link ${name} to your account`"
      :sub="linkSub"
    >
      <template v-if="link && link.phase === 'code' && link.code">
        <p
          class="muon-setup-steps__code"
          data-tid="link-code"
          :aria-label="`Code ${link.code.split('').join(' ')}`"
        >
          {{ link.code }}
        </p>
        <a
          v-if="/^https?:\/\//i.test(link.url || '')"
          class="muon-setup-steps__link"
          :href="link.url"
          target="_blank"
          rel="noopener"
          data-tid="link-open"
        >Open the link page</a>
      </template>
      <p
        v-else-if="link && link.phase === 'failed'"
        class="muon-setup-steps__error"
        data-tid="link-failed"
      >
        Linking didn't finish. Try again, or skip and link {{ name }} later from Control.
      </p>
      <template v-else>
        <v-progress-circular
          indeterminate
          size="20"
          width="2"
        />
        <p
          v-if="here >= 30 && !(link && link.phase === 'offer')"
          class="muon-setup-steps__muted"
          role="status"
          data-tid="link-late"
        >
          {{ $t('app.muon.setup.link_late', { name }) }}
        </p>
      </template>
      <p
        v-if="writeError"
        class="muon-setup-steps__error"
        data-tid="write-error"
      >
        {{ writeError }}
      </p>
      <template #footer>
        <v-btn
          text
          class="setup-step__back"
          :disabled="busy"
          data-tid="link-cancel"
          @click="cancelLink"
        >
          Back
        </v-btn>
        <v-btn
          text
          :disabled="busy"
          data-tid="remote-skip"
          @click="chooseRemote('later')"
        >
          Skip for now
        </v-btn>
        <app-btn
          v-if="link && link.phase === 'failed'"
          color="primary"
          :loading="busy"
          data-tid="link-retry"
          @click="chooseRemote('cloud')"
        >
          Try again
        </app-btn>
      </template>
    </setup-step-card>

    <!-- S7 First calibration: each item happens at the printer -->
    <setup-step-card
      v-else-if="screen === 'S7'"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      title="First calibration"
      :sub="`These happen at ${name}. Follow its screen; this page moves on by itself.`"
    >
      <ul class="muon-setup-steps__checklist muon-setup-steps__ready">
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
          <span class="muon-setup-steps__ready-title">{{ item.title }}</span>
          <span class="muon-setup-steps__network-meta">{{ item.note }}</span>
          <v-btn
            v-if="item.skippable"
            x-small
            text
            :disabled="busy"
            :data-tid="`ready-skip-${item.id}`"
            @click="skipReadyItem(item.id)"
          >
            Skip
          </v-btn>
        </li>
      </ul>
      <p
        v-if="writeError"
        class="muon-setup-steps__error"
        data-tid="write-error"
      >
        {{ writeError }}
      </p>
      <template #footer>
        <v-btn
          v-if="previous"
          text
          class="setup-step__back"
          :disabled="busy"
          data-tid="setup-back"
          @click="goBack"
        >
          Back
        </v-btn>
        <v-btn
          text
          :disabled="busy"
          data-tid="ready-later"
          @click="calibrateLater"
        >
          {{ $t('app.muon.setup.calibration_later') }}
        </v-btn>
      </template>
    </setup-step-card>

    <!-- S7f: nothing is left to answer. The printer stays in set-up until somebody ends it. -->
    <setup-step-card
      v-else-if="screen === 'S7f'"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      :title="$t('app.muon.setup.finishing.title', { name }).toString()"
      :sub="finishFailed ? '' : $t('app.muon.setup.finishing.sub').toString()"
      data-tid="setup-finishing"
    >
      <v-progress-circular
        v-if="!finishFailed"
        indeterminate
        size="20"
        width="2"
      />
      <template v-else>
        <p
          class="muon-setup-steps__error"
          data-tid="write-error"
        >
          {{ writeError || $t('app.muon.setup.finishing.failed', { name }) }}
        </p>
      </template>
      <template
        v-if="finishFailed"
        #footer
      >
        <app-btn
          color="primary"
          :loading="busy"
          data-tid="setup-finish-again"
          @click="finish"
        >
          {{ $t('app.muon.setup.finishing.again') }}
        </app-btn>
      </template>
    </setup-step-card>

    <!-- S8p: set up; its knob opens it -->
    <setup-press-card
      v-else-if="screen === 'S8p'"
      :name="name"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      :watched="!overBluetooth"
      @pressed="$emit('pressed')"
    />

    <!-- S8, S10: done -->
    <setup-step-card
      v-else-if="screen === 'S8' || screen === 'S10'"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      :title="`${name} is set up`"
      :sub="$t(checksLeft ? 'app.muon.setup.done.checks_left' : 'app.muon.setup.done.ready').toString()"
    >
      <p
        v-if="!overBluetooth && network.ssid && screen === 'S8'"
        class="muon-setup-steps__muted"
        data-tid="setup-back-to-wifi"
      >
        {{ $t('app.muon.setup.done.back_to_wifi', { name, ssid: network.ssid }) }}
      </p>
      <slot name="done" />
    </setup-step-card>

    <!-- S9: another device is at it. -->
    <setup-step-card
      v-else-if="state && state.driver && state.driver.kind !== 'panel'"
      :flat="overBluetooth"
      :title="$t('app.muon.setup.elsewhere.title', { name }).toString()"
      data-tid="setup-elsewhere"
    >
      <p>{{ $t('app.muon.setup.elsewhere.body', { name, device: deviceName }) }}</p>
      <p class="muon-setup-steps__muted">
        {{ freeWords }}
      </p>
      <slot
        v-if="overBluetooth"
        name="elsewhere"
      />
    </setup-step-card>

    <!-- S9: the printer's screen is in charge. The panel can finish every step on its own. -->
    <setup-step-card
      v-else
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      :title="`Carry on at ${name}'s screen`"
      :sub="network.addresses.length ? `${name} is on ${network.ssid || 'the network'}.` : ''"
    >
      <p class="muon-setup-steps__muted">
        Someone is setting {{ name }} up at the printer. This page follows along.
      </p>
      <slot name="elsewhere" />
    </setup-step-card>
  </div>
</template>

<script lang="ts">
import { acceptEnter, keyField, watchKeyField } from '@/components/widgets/wifi/keyField'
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
import SetupStepCard from './SetupStepCard.vue'
import SetupGateCard from './SetupGateCard.vue'
import SetupPressCard from './SetupPressCard.vue'

export type PrinterCheck = 'match' | 'mismatch' | 'unknown'

type RemoteMode = 'local' | 'cloud' | 'later'

const READY_TITLES: Record<string, string> = {
  transport_clips: 'Take out the transport clips',
  self_test: 'Run the self-test',
  load_filament: 'Load filament'
}

/** The printer has been silent this long: the Connecting card adds what to check. */
const CONNECTING_HINT_AFTER_MS = 15000

const JOIN_PHASES = ['saving', 'associating', 'authenticating', 'dhcp', 'internet_check', 'update_check']

/**
 * First-run setup's steps (05-phone-setup-page.md §3), each in the shared
 * step card, for any page with a `SetupClient`: `/setup` on the printer's
 * hotspot, and Control setting a printer up over Bluetooth. Which screen
 * shows is `screenFor`'s answer alone; this component keeps no step order.
 * Steps that need someone at the printer (the first calibration, other
 * network and enterprise Wi-Fi) stay on its screen. Every wait here ends: by
 * itself, or with what to do next.
 */
@Component({ components: { SetupFrame, WifiEye, SetupStepCard, SetupGateCard, SetupPressCard, PlainSendDialog: () => import('@/components/widgets/wifi/PlainSendDialog.vue') } })
export default class SetupWifiSteps extends Vue {
  @Prop({ type: Object, required: true })
  readonly client!: SetupClient

  @Prop(Boolean) readonly staged!: boolean

  get connectingFrame () { return this.staged && !this.unavailable && this.screen === 'S0' && !this.addressAdvice && this.lostFor < 5 }

  get framed () { return this.staged && !this.addressAdvice && this.lostFor < 5 && !this.unreachable }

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
    const ssid = this.state?.hotspot?.ssid
    return ssid
      ? `Make sure this device is still on the Wi-Fi network ${ssid}.`
      : 'Make sure this device is still on the same Wi-Fi network as the printer.'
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
      : GATEWAY_STATUSES.includes(error.status) ? this.cannotReach : `${this.name} refused that: ${message}`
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
    if (!this.pressStart) return this.$t('app.muon.setup.elsewhere.free').toString()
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
    return this.state?.printer.name ?? 'The printer'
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

  get eyebrow (): string {
    if (this.staged) return ''
    const steps = frameSteps(this.state, this.screen)
    const at = steps.findIndex(step => step.status === 'on')
    if (at < 0) return ''
    return this.state?.state === 'complete' ? `Step ${at + 1} of ${steps.length}` : `Step ${at + 1}`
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
    if (this.state.capabilities.cloud_link === false) return `${this.name} can't link to an account`
    if (this.network.internet !== true) return `Needs ${this.name} on the internet`
    if (this.state.clock.synced !== true) return `Waiting for ${this.name}'s clock to set`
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
        title: 'Link to my Muon3D account',
        detail: 'See it and print from anywhere',
        disabled: this.cloudBlocked
      },
      {
        mode: 'local' as const,
        title: 'Only on this network',
        detail: 'Nothing leaves your network',
        disabled: null
      }
    ]
  }

  get remoteError (): string {
    const code = this.remote.error?.code
    if (code === 'no_internet') return `${this.name} needs the internet to link.`
    if (code === 'clock_unsynced') return `${this.name}'s clock isn't set yet. Try again in a moment.`
    return `${this.name} couldn't start linking. Try again, or skip for now.`
  }

  get linkSub (): string {
    const link = this.link
    if (link?.phase === 'code') return 'Enter this code on the link page, signed in to your Muon3D account.'
    // KAN-12833: a printer may keep its owner's email to itself.
    if (link?.phase === 'offer') return link.account ? `Confirm ${link.account} on ${this.name}'s screen.` : "Confirm on the printer's screen."
    if (link?.phase === 'linked') return link.account ? `Linked to ${link.account}.` : 'Linked to an account.'
    if (link?.phase === 'failed') return ''
    return 'Getting a code…'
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
        title: READY_TITLES[item.id] ?? item.id.replace(/_/g, ' '),
        running: running === item.id,
        note: running === item.id
          ? 'Running now'
          : item.status === 'done' ? 'Done' : item.status === 'skipped' ? 'Skipped' : item.status === 'failed' ? 'Failed: try again at the printer' : required.has(item.id) ? 'Needed' : 'Optional',
        // Required items always happen; the phone can only skip the optional ones.
        skippable: !required.has(item.id) && item.status === 'pending' && running !== item.id
      }))
  }

  get joiningSsid (): string {
    return this.state?.op?.target ?? this.selected ?? this.network.ssid ?? 'the network'
  }

  get checklist () {
    const op = this.state?.op
    const at = JOIN_PHASES.indexOf(String(op?.phase ?? 'saving'))
    const step = (label: string, phase: string) => {
      const i = JOIN_PHASES.indexOf(phase)
      return { label, status: at > i ? 'done' : at === i ? 'now' : 'next' }
    }
    const items = [
      step('Password accepted', 'authenticating'),
      step('Got an address', 'dhcp'),
      step('Checking internet', 'internet_check'),
      step('Checking for updates', 'update_check')
    ]
    if (op?.kind === 'region_apply') items.unshift({ label: 'Setting the region', status: 'now' })
    return items
  }

  get joinError (): string | null {
    const error = this.network.error
    if (!error || error.code === 'portal_required') return null
    const ssid = String(error.detail?.ssid ?? this.network.ssid ?? 'the network')
    return joinErrorCopy(error, this.name, ssid)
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
    if (code === 'region_busy') return 'The Wi-Fi radio is busy. Try again in a moment.'
    if (code === 'needs_reregistration') return 'This printer needs re-registering. Contact support.'
    return 'We could not apply that region.'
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
    if (this.staged) {
      this.$nextTick(() => {
        const heading = this.$el?.querySelector<HTMLElement>('.setup-step h1')
        if (heading) {
          heading.tabIndex = -1
          heading.focus()
        }
      })
    }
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
    if (!code) return 'not detected'
    try {
      return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code
    } catch {
      return code
    }
  }

  unusable (n: SetupNetwork): string | null {
    if (!n.supported || n.security === 'wep') return 'Not supported'
    if (n.security === 'enterprise') return `Enterprise: set it up on ${this.name}'s screen`
    if (!n.channel_permitted) return `Its channel isn't allowed in ${this.name}'s region: use its screen`
    return null
  }

  networkMeta (n: SetupNetwork): string {
    const parts = [`${n.signal}%`, n.band ? `${n.band} GHz` : '']
    if (this.needsPassword(n)) parts.unshift('Secured')
    if (n.saved) parts.push('Saved')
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
    if (!result) this.scanError = `${this.name} didn't answer the scan. Scan again.`
    else if (!result.ok) this.scanError = `${this.name} couldn't scan for networks. Scan again.`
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
  }

  get unreachable (): boolean {
    return setupState.unreachable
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
      this.passwordError = 'A Wi-Fi password is 8 to 63 characters, or 64 hexadecimal digits.'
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
    if (found === 'mismatch') return 'This address now reaches a different printer. The password was not sent. To set that one up, load this page again.'
    return `${unconfirmedText(this.name)} The password was not sent.`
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
    if (psk && this.writeError?.includes(psk)) this.writeError = `${this.name} refused that.`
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

<style lang="scss" scoped>
.muon-setup-steps {
  container-type: inline-size;

  &__title {
    font-size: var(--m3d-text-lg);
    font-weight: var(--m3d-weight-semibold);
    color: var(--m3d-text);
    margin: 0 0 8px;
  }

  &__lede,
  &__muted {
    font-size: var(--m3d-text-sm);
    color: var(--m3d-text-muted);
    margin: 0 0 12px;
  }

  &__error {
    font-size: var(--m3d-text-sm);
    color: var(--m3d-danger, #e5484d);
    margin: 8px 0;
  }

  &__plan {
    margin: 0 0 16px;
    padding-left: 20px;
    color: var(--m3d-text);
    font-size: var(--m3d-text-sm);

    li {
      margin-bottom: 4px;
    }
  }

  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
  }

  &__network {
    border: 1px solid var(--m3d-border);
    border-radius: var(--m3d-radius-md);
    background: var(--m3d-surface-2);
    margin-bottom: 8px;

    &.is-card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 12px;
    }

    &.is-open {
      border-color: var(--m3d-accent-line);
    }

    &.is-disabled {
      opacity: 0.6;
    }
  }

  &__network-row {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    width: 100%;
    padding: 10px 12px;
    background: none;
    border: 0;
    color: inherit;
    text-align: left;
    cursor: pointer;

    &:disabled {
      cursor: default;
    }
  }

  &__network-name {
    font-weight: var(--m3d-weight-medium);
    color: var(--m3d-text);
  }

  &__network-meta {
    font-family: var(--m3d-font-mono);
    font-size: var(--m3d-text-xs);
    color: var(--m3d-text-muted);
  }

  &__join {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0 12px 12px;
  }

  &__key {
    flex: 1;
    min-width: 0;
  }

  @container (min-width: 480px) {
    &__join {
      flex-direction: row;
      align-items: flex-start;
    }
  }

  @container (max-width: 340px) {
    // Leave room for the eye button inside the field on the narrowest cards.
    &__network.is-open {
      margin-inline: -12px;
    }

    &__join {
      padding-inline: 4px;
    }
  }

  &__confirm {
    margin-top: 8px;
    font-size: var(--m3d-text-sm);
    color: var(--m3d-text-muted);
  }

  &__skip {
    margin-top: 4px;
  }

  &__checklist {
    list-style: none;
    padding: 0;
    margin: 0 0 12px;

    li {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 0;
      font-size: var(--m3d-text-sm);
      color: var(--m3d-text-muted);

      &.is-done,
      &.is-now {
        color: var(--m3d-text);
      }
    }
  }

  &__region {
    font-size: var(--m3d-text-sm);
    margin: 12px 0 4px;
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
}
</style>
