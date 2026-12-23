<template>
  <div class="muon-setup-steps">
    <!-- A line to look at, not a question: the printer's screen shows the same (`app_setup`). -->
    <p
      v-if="code && newWays"
      class="muon-setup-steps__code"
      data-tid="setup-code"
    >
      Code <strong>{{ code }}</strong>, also on {{ name }}'s screen
    </p>

    <!-- The emergency stop while something moves or heats: at once, no question, whoever is setting up. -->
    <div
      v-if="moving"
      class="muon-setup-steps__stop"
    >
      <v-btn
        v-if="stopWorks"
        block
        large
        color="error"
        data-tid="setup-estop"
        @click="stop"
      >
        Emergency stop
      </v-btn>
      <p
        v-else
        class="muon-setup-steps__muted"
        data-tid="setup-estop-at-printer"
      >
        To stop it, use {{ name }}'s screen.
      </p>
      <p
        v-if="stopSaid"
        class="muon-setup-steps__error"
        role="alert"
        data-tid="setup-estop-said"
      >
        {{ stopSaid }}
      </p>
    </div>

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
    </setup-step-card>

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
      <p
        v-if="waitedLong"
        class="muon-setup-steps__muted"
        data-tid="setup-connecting-hint-open"
      >
        <a
          class="muon-setup-steps__link"
          :href="printerPageUrl"
        >Open the printer's page</a>
      </p>
    </setup-step-card>

    <!-- A second device sees who (`app_setup`); it can take over once that one goes quiet. -->
    <setup-step-card
      v-else-if="screen === 'SH'"
      :flat="overBluetooth"
      :title="`${holder} is setting ${name} up`"
      sub="This page follows along. If that device goes quiet, you can take over here."
      data-tid="setup-held"
    >
      <p
        v-if="eyebrow"
        class="muon-setup-steps__muted"
      >
        {{ eyebrow }}
      </p>
    </setup-step-card>

    <setup-step-card
      v-else-if="screen === 'SA'"
      :flat="overBluetooth"
      :title="`Press Let it on ${name}'s screen`"
      sub="Somebody has to allow this device at the printer."
      data-tid="setup-ask"
    >
      <v-progress-circular
        indeterminate
        size="20"
        width="2"
      />
    </setup-step-card>

    <setup-step-card
      v-else-if="screen === 'SN'"
      :flat="overBluetooth"
      :title="letInAfterAll ? `${name} lets you in now` : `Somebody at ${name} said no`"
      :sub="letInAfterAll ? '' : 'Set it up at its screen: turn the knob to Set up here and press it.'"
      data-tid="setup-turned-away"
    >
      <slot name="elsewhere" />
      <template
        v-if="letInAfterAll"
        #footer
      >
        <app-btn
          color="primary"
          :loading="busy"
          data-tid="setup-again"
          @click="start"
        >
          Set up again
        </app-btn>
      </template>
    </setup-step-card>

    <setup-step-card
      v-else-if="screen === 'SQ'"
      :flat="overBluetooth"
      :title="`${name} is asking about another device`"
      sub="This device is in line. Keep this page open: it asks by itself."
      data-tid="setup-in-line"
    >
      <v-progress-circular
        indeterminate
        size="20"
        width="2"
      />
    </setup-step-card>

    <!-- Nobody answered is not a No: the same question can be asked again after the pause. -->
    <setup-step-card
      v-else-if="screen === 'SW'"
      :flat="overBluetooth"
      title="Nobody answered at the printer"
      :sub="`Stand at ${name}, ask again, and press Let it on its screen.`"
      data-tid="setup-ask-again"
    >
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
          :disabled="pauseLeft > 0"
          data-tid="setup-ask-again-button"
          @click="start"
        >
          {{ pauseLeft > 0 ? `Ask again in ${pauseLeft} s` : 'Ask again' }}
        </app-btn>
      </template>
    </setup-step-card>

    <!-- S1 Start (05 §3) -->
    <setup-step-card
      v-else-if="screen === 'S1'"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      :title="`Set up ${display}`"
      :sub="startSub"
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
          {{ quietHolder ? 'Take over' : 'Start' }}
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
          {{ scanning ? 'Looking for networks…' : `${networks.length} networks nearby` }}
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
        <form
          v-if="selected === n.ssid"
          class="muon-setup-steps__join"
          @submit.prevent="join(n)"
        >
          <v-text-field
            v-if="needsPassword(n)"
            v-model="password"
            :type="showPassword ? 'text' : 'password'"
            :label="`Password for ${n.ssid}`"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            dense
            outlined
            hide-details="auto"
            :error-messages="passwordError"
            :append-icon="showPassword ? '$eyeOff' : '$eye'"
            data-tid="wifi-password"
            @click:append="showPassword = !showPassword"
          />
          <app-btn
            color="primary"
            type="submit"
            :loading="busy"
            :disabled="needsPassword(n) && !password"
            data-tid="wifi-connect"
          >
            Connect and continue
          </app-btn>
        </form>
      </div>

      <p
        v-if="writeError"
        class="muon-setup-steps__error"
        data-tid="write-error"
      >
        {{ writeError }}
      </p>

      <!-- Over Bluetooth: the six characters are compared once, before the first password (`app_setup`). -->
      <div
        v-if="comparing"
        class="muon-setup-steps__confirm"
        data-tid="ble-password-compare"
      >
        <p>{{ name }}'s screen shows <strong>{{ code }}</strong>. Is it the same there?</p>
        <v-btn
          small
          text
          data-tid="ble-password-differs"
          @click="codeDiffers"
        >
          They don't match
        </v-btn>
        <v-btn
          small
          text
          color="primary"
          data-tid="ble-password-match"
          @click="codeMatches"
        >
          They match
        </v-btn>
      </div>

      <plain-send-dialog
        v-if="plainAsk"
        :printer="name"
        :ways="plainAsk.ownWifi ? ownWifiWays : encryptedWays"
        :own-wifi="plainAsk.ownWifi"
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
        <p class="muon-setup-steps__region">
          Region: <strong>{{ countryName(regionCountry) }}</strong>
        </p>
        <p
          v-if="network.region_error"
          class="muon-setup-steps__error"
        >
          {{ regionError }}
        </p>
        <p class="muon-setup-steps__muted">
          To choose another region, use {{ name }}'s screen.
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
      <template v-if="link && link.phase === 'code'">
        <p
          class="muon-setup-steps__code"
          data-tid="link-code"
          :aria-label="`Code ${link.code.split('').join(' ')}`"
        >
          {{ link.code }}
        </p>
        <a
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
      <v-progress-circular
        v-else
        indeterminate
        size="20"
        width="2"
      />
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
      <template
        v-if="previous"
        #footer
      >
        <v-btn
          text
          class="setup-step__back"
          :disabled="busy"
          data-tid="setup-back"
          @click="goBack"
        >
          Back
        </v-btn>
      </template>
    </setup-step-card>

    <!-- S8, S10: done -->
    <setup-step-card
      v-else-if="screen === 'S8' || screen === 'S10'"
      :eyebrow="eyebrow"
      :flat="overBluetooth"
      :title="`${name} is set up`"
      :sub="state && state.needs_press ? `Press the knob on ${name} once.` : 'It\'s ready for its first print.'"
    >
      <slot name="done" />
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
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { SetupHttpError, type PostOptions, type SetupClient } from '@/services/muon-setup/client'
import { pageLanguageFor } from '@/services/muon-setup/language'
import { screenFor, type ScreenId } from '@/services/muon-setup/screen'
import { frameSteps, previousStep } from '@/services/muon-setup/steps'
import { setLocal, setupState } from '@/services/muon-setup/state'
import { hasAppSetup } from '@/services/muon-setup/types'
import type { LinkState, SetupLive, SetupNetwork, SetupResult, SetupState, StepId } from '@/services/muon-setup/types'
import { cloudState } from '@/services/muon-cloud/state'
import { accountCheck } from '@/services/muon-setup/account'
import { holderName } from '@/services/muon-setup/device'
import { joinErrorCopy, validPsk, writeErrorCopy } from '@/services/muon-setup/wifiCopy'
import { browserForbidsPlain, OWN_WIFI_WAYS, ownWifiWayText, unconfirmedText, type EncryptedWay } from '@/services/wifi/plain-send'
import SetupStepCard from './SetupStepCard.vue'

export type PrinterCheck = 'match' | 'mismatch' | 'unknown'

type RemoteMode = 'local' | 'cloud' | 'later'

const READY_TITLES: Record<string, string> = {
  transport_clips: 'Take out the transport clips',
  self_test: 'Run the self-test',
  load_filament: 'Load filament'
}

/** The printer has been silent this long: the Connecting card adds what to check. */
const CONNECTING_HINT_AFTER_MS = 15000

/** The wait for "Let it" asks this often. */
const ASK_INTERVAL_MS = 2000
/** In line behind another device's question. */
const LINE_INTERVAL_MS = 5000
/** The printer's answer to "nobody answered" comes on the next claim after the question ends; wait this long for it. */
const ASK_GRACE_MS = 10000

const JOIN_PHASES = ['saving', 'associating', 'authenticating', 'dhcp', 'internet_check', 'update_check']

/**
 * First-run setup's steps (05-phone-setup-page.md §3), each in the shared
 * step card, for any page with a `SetupClient`: `/setup` on the printer's
 * hotspot, and Control setting a printer up over Bluetooth. Which screen
 * shows is `screenFor`'s answer alone; this component keeps no step order.
 * Steps that need someone at the printer (the first calibration, other
 * network, enterprise Wi-Fi and the region picker) stay on its screen.
 */
@Component({ components: { SetupStepCard, PlainSendDialog: () => import('@/components/widgets/wifi/PlainSendDialog.vue') } })
export default class SetupWifiSteps extends Vue {
  @Prop({ type: Object, required: true })
  readonly client!: SetupClient

  @Prop({ type: Boolean, default: false })
  readonly overBluetooth!: boolean

  /** This is the page of the printer's own Wi-Fi: a password is asked about in that page's own words (KAN-13103). */
  @Prop({ type: Boolean, default: false })
  readonly ownWifi!: boolean

  /** Over Bluetooth, the six characters as the printer's screen shows them. */
  @Prop({ type: String, default: '' })
  readonly code!: string

  /**
   * The person already pressed Start on the page around this one (the new-printer
   * start page): press this step's Start for them, once, when it first shows.
   */
  @Prop({ type: Boolean, default: false })
  readonly autoStart!: boolean

  /** Encrypted ways to this printer that are there now, offered before a plain send (KAN-12698). */
  @Prop({ type: Array, default: () => [] })
  readonly encryptedWays!: EncryptedWay[]

  /** Asked before a plain send, and again right before it. Without one the page's own printer is meant. */
  @Prop({ type: Function, default: null })
  readonly checkPrinter!: (() => Promise<PrinterCheck>) | null

  /** A join waiting for "send without encryption?". Dropped with the answer: the yes is never kept. */
  plainAsk: { network: SetupNetwork, psk: string, blocked: boolean, unconfirmed: boolean, ownWifi?: 'sealed' | 'readable' } | null = null
  readonly ownWifiWays = OWN_WIFI_WAYS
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
  password = ''
  showPassword = false
  passwordError: string | null = null
  busy = false
  writeError: string | null = null
  confirmSkip = false
  languages: string[] = []
  nameDraft = ''
  readyManifest: Array<Record<string, unknown>> = []
  remoteChoice: RemoteMode | null = null

  get state (): SetupState | null {
    return setupState.state
  }

  /** The printer knows who sets it up (`app_setup`). */
  get newWays (): boolean {
    return hasAppSetup(this.state)
  }

  get holder (): string {
    return holderName(this.state?.driver)
  }

  /** Another device held it and has gone quiet: this one may take over. */
  get quietHolder (): boolean {
    const driver = this.state?.driver
    return this.newWays && !!driver?.lapsed && driver.client_id !== setupState.local.clientId
  }

  get startSub (): string {
    if (this.quietHolder) return `${this.holder} went quiet.`
    if (this.state?.ask_first && setupState.local.droveSetup) return `Set-up started again at ${this.name}.`
    return "About three minutes. Keep this page open until it says you're done."
  }

  /** A check or a calibration is on: something may move or heat. */
  get moving (): boolean {
    return this.screen === 'S7' || this.state?.op?.kind === 'ready_item'
  }

  /** An older printer takes no stop over a set-up Bluetooth link; every other way does. */
  get stopWorks (): boolean {
    return !this.overBluetooth || this.newWays
  }

  /** What the printer's screen follows while this page sets it up. The password goes as its length only. */
  get live (): SetupLive | null {
    if (!this.newWays || this.state?.driver?.client_id !== setupState.local.clientId) return null
    switch (this.screen) {
      case 'S3': {
        const network = this.selectedNetwork
        return {
          step: 'network',
          ...(network ? { choice: network.ssid } : {}),
          ...(network && this.needsPassword(network) ? { field: 'password' as const, length: Math.min(this.password.length, 64) } : {})
        }
      }
      case 'S4':
      case 'S4r':
        return { step: 'network' }
      case 'S5':
        if (this.cursor === 'name') return { step: 'name', field: 'name', text: this.nameDraft.slice(0, 32) }
        return { step: this.cursor === 'update' ? 'update' : 'remote' }
      case 'S6':
        return { step: 'remote' }
      case 'S7':
        return { step: 'ready' }
      default:
        return null
    }
  }

  get liveText (): string {
    return JSON.stringify(this.live)
  }

  @Watch('liveText', { immediate: true })
  onLive () {
    this.client.sendLive?.(this.live)
  }

  /** The `account_check` this page already replaced, so it does so once. */
  private replaced = ''

  /** Whose a waiting account request is, where this page is signed in: its own, somebody else's, or unknown. */
  get requestIs (): 'own' | 'other' | 'unknown' {
    const link = this.link
    const email = cloudState.account?.email
    if (!this.newWays || link?.phase !== 'offer' || !link.account_check || !email) return 'unknown'
    return accountCheck(email) === link.account_check ? 'own' : 'other'
  }

  /** Somebody else's request is cancelled and this account's own started, before anybody is asked to press. */
  @Watch('requestIs', { immediate: true })
  async onRequest (whose: string) {
    const link = this.link
    if (whose !== 'other' || link?.phase !== 'offer' || this.replaced === link.account_check) return
    if (this.state?.driver?.client_id !== setupState.local.clientId) return
    this.replaced = link.account_check ?? ''
    if (await this.cancelLink()) await this.chooseRemote('cloud')
  }

  /** A join waiting for "are the six characters the same?". */
  comparing: { network: SetupNetwork, psk: string } | null = null
  private compared = false

  async codeMatches () {
    const waiting = this.comparing
    this.comparing = null
    this.compared = true
    if (waiting) await this.sendJoin(waiting.network, waiting.psk)
  }

  /** Not the same: nothing is sent, and the page around this one hangs up. */
  codeDiffers () {
    this.comparing = null
    this.password = ''
    this.$emit('code-differs')
  }

  stopSaid: string | null = null

  async stop () {
    this.stopSaid = null
    const sent = await this.client.emergencyStop()
    this.stopSaid = sent ? 'Stop sent.' : `The stop didn't get through. Use ${this.name}'s screen or its power switch.`
  }

  private askTimer: ReturnType<typeof setInterval> | null = null
  private tickTimer: ReturnType<typeof setInterval> | null = null
  now = Date.now()

  /** Turned away, and since let in at the printer's screen: our entry has left its list. */
  get letInAfterAll (): boolean {
    const id = setupState.local.turnedAwayId
    return !!id && !(this.state?.turned_away ?? []).some(entry => entry.id === id)
  }

  /** Whole seconds until the printer takes another question. */
  get pauseLeft (): number {
    return Math.max(0, Math.ceil(((setupState.local.refusalUntil ?? 0) - this.now) / 1000))
  }

  /** While the printer's screen decides, or another device holds it, ask again every 2 s. */
  private pollWaiting (screen: ScreenId) {
    if (this.askTimer !== null) clearInterval(this.askTimer)
    if (this.tickTimer !== null) clearInterval(this.tickTimer)
    this.askTimer = this.tickTimer = null
    if (screen === 'SW') {
      this.now = Date.now()
      this.tickTimer = setInterval(() => { this.now = Date.now() }, 1000)
    }
    // The account code comes only in answers to this page's own claim, so that step claims too.
    const account = screen === 'S6' && this.newWays
    if (!account && screen !== 'SA' && screen !== 'SQ' && screen !== 'SH' && screen !== 'SN') return
    this.askTimer = setInterval(() => this.askAgain(screen), screen === 'SQ' ? LINE_INTERVAL_MS : ASK_INTERVAL_MS)
  }

  private askAgain (screen: ScreenId) {
    // Well past the question's time (a tab that slept): a claim now could put a new question up unasked.
    if (screen === 'SA' && Date.now() >= (setupState.local.refusalUntil ?? 0) + ASK_GRACE_MS) {
      setLocal({ refusal: 'unanswered', refusalUntil: Date.now() })
      return
    }
    const again = screen === 'SH' || screen === 'SN' ? this.client.get() : this.client.claimDriver()
    Promise.resolve(again).catch(() => null)
  }

  get screen (): ScreenId {
    return screenFor(setupState.state, setupState.local)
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
    const steps = frameSteps(this.state, this.screen)
    const at = steps.findIndex(step => step.status === 'on')
    return at < 0 ? '' : `Step ${at + 1} of ${steps.length}`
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
    if (link?.phase === 'offer' && this.requestIs === 'other') return 'Getting your own code…'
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
    return this.state?.region.detected_country ?? null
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
    this.writeError = null
  }

  /** The internet or clock went while "Link to my account" was picked: fall back to the choice that works. */
  @Watch('cloudBlocked')
  onCloudBlocked (blocked: string | null) {
    if (blocked && this.remoteChoice === 'cloud') this.remoteChoice = 'local'
  }

  @Watch('screen', { immediate: true })
  onScreen (screen: ScreenId, before?: ScreenId) {
    if (screen === 'S3' && before !== 'S3') this.scan(true)
    this.pollWaiting(screen)
    // Following another device never turns into taking over by itself: that is a press of "Take over".
    if (screen === 'SH' || screen === 'SN' || screen === 'SW') this.autoStarted = true
    // Allowed at the printer: go on with what the refused claim did not get to.
    if ((before === 'SA' || before === 'SQ') && this.state?.driver?.client_id === setupState.local.clientId) this.start()
    this.maybeAutoStart()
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
    this.cancelAutoWait?.()
    if (this.hintTimer !== null) clearTimeout(this.hintTimer)
    if (this.askTimer !== null) clearInterval(this.askTimer)
    if (this.tickTimer !== null) clearInterval(this.tickTimer)
  }

  private optionsLoaded: Promise<unknown> = Promise.resolve()

  created () {
    this.hintTimer = setTimeout(() => { this.waitedLong = true }, CONNECTING_HINT_AFTER_MS)
    this.optionsLoaded = Promise.resolve(this.client.options())
      .then(o => {
        this.languages = (o.languages ?? []).map(l => l.code)
        this.readyManifest = o.ready_manifest?.items ?? []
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
    // Gone, or the page around this one took its "start" back (a mismatch): claim nothing.
    if (this.gone || !this.autoStart) {
      this.busy = false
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

  async scan (rescan: boolean) {
    this.scanning = true
    this.scanError = null
    try {
      const result = await this.client.networks(rescan)
      this.networks = result.networks ?? []
      this.cable = result.ethernet?.carrier ? result.ethernet.address : null
      if (!result.ok && result.error) this.scanError = `${this.name} couldn't scan for networks. Scan again.`
    } catch {
      this.scanError = `${this.name} didn't answer the scan. Scan again.`
    } finally {
      this.scanning = false
    }
  }

  choose (n: SetupNetwork) {
    if (this.selected !== n.ssid) {
      this.selected = n.ssid
      this.password = ''
      this.passwordError = null
      this.showPassword = false
    }
    this.writeError = null
  }

  /** Posts a write, and says why it was refused. Resolves to whether it went through. */
  async write (path: string, body: Record<string, unknown> = {}, opts?: PostOptions): Promise<boolean> {
    if (this.busy) return false
    this.busy = true
    this.writeError = null
    try {
      const result: SetupResult | null = await this.client.post(path, body, opts)
      // No answer: the next state says what happened.
      if (!result) return true
      if (result.ok) return true
      // Held by nobody: this page's token no longer counts, so claim again; the person presses once more.
      const holder = result.state?.driver
      if (this.newWays && result.error?.code === 'held' && (!holder || holder.lapsed)) await this.client.claimDriver()
      // Changed meanwhile: the new state is already on screen, which is all there is to say (`app_setup`).
      if (this.newWays && result.error?.code === 'stale_rev') return false
      this.writeError = writeErrorCopy(result.error, this.name)
      return false
    } catch (error) {
      // By the printer's fixed code, never by its sentence.
      const unpressed = error instanceof SetupHttpError && error.reason === 'nobody_pressed_yet'
      this.writeError = unpressed
        ? `Press the knob on ${this.name} once, then try again.`
        : error instanceof SetupHttpError
          ? `${this.name} refused that: ${error.message}`
          : String((error as Error)?.message ?? error)
      return false
    } finally {
      this.busy = false
    }
  }

  async start () {
    this.busy = true
    try {
      // A printer with `app_setup` is claimed first: every later write carries the claim's token.
      if (this.newWays) {
        const claim = await this.client.claimDriver()
        if (claim && !claim.ok) {
          // Held, asked at the printer, or turned away: the screen says which.
          const said = claim.error?.code === 'busy' && claim.error.detail?.op === 'ask' ? 'ask' : claim.error?.code ?? ''
          if (!['held', 'ask_at_printer', 'turned_away', 'no_answer', 'ask'].includes(said)) this.writeError = writeErrorCopy(claim.error, this.name)
          return
        }
        setLocal({ droveSetup: true })
      }
      // The clock and time zone first: only this page knows the owner's (02 §5.4).
      await this.client.postClock()
      if (this.state?.steps.language.status === 'pending') {
        const code = pageLanguageFor(this.state, this.languages, navigator.languages ?? [navigator.language], null)
        await this.client.post('language', { code }).catch(() => null)
      }
      if (this.newWays) return
      const claimed = await this.client.claimDriver()
      if (claimed && !claimed.ok) this.writeError = writeErrorCopy(claimed.error, this.name)
      else setLocal({ droveSetup: true })
    } catch (error) {
      this.writeError = String((error as Error)?.message ?? error)
    } finally {
      this.busy = false
    }
  }

  async join (n: SetupNetwork) {
    const psk = this.password
    if (this.needsPassword(n) && !validPsk(psk)) {
      this.passwordError = 'A Wi-Fi password is 8 to 63 characters, or 64 hexadecimal digits.'
      return
    }
    this.passwordError = null
    if (this.overBluetooth && this.newWays && this.needsPassword(n) && !this.compared) {
      this.comparing = { network: n, psk }
      return
    }
    // The printer's own Wi-Fi: ask once, in its own words. No comparing there, and nothing is asked without a password.
    if (this.ownWifi && this.needsPassword(n)) {
      // Whether it really goes encrypted decides what is said.
      const sealed = !!(this.client as { seals?: (psk: string) => boolean }).seals?.(psk)
      this.password = ''
      this.plainAsk = { network: n, psk, blocked: false, unconfirmed: false, ownWifi: sealed ? 'sealed' : 'readable' }
      return
    }
    // A password this page cannot send encrypted: ask first, every time (KAN-12698).
    if (this.needsPassword(n) && this.client.sendsPlain?.()) {
      if (this.checking) return
      this.checking = true
      const client = this.client
      const blocked = browserForbidsPlain()
      const found = blocked ? 'match' : await this.whoIsThere()
      this.checking = false
      if (this.gone || client !== this.client) return
      this.password = ''
      if (found === 'mismatch') {
        this.writeError = this.notSent(found)
        return
      }
      this.plainAsk = { network: n, psk, blocked, unconfirmed: found !== 'match' }
      return
    }
    await this.sendJoin(n, psk)
  }

  cancelPlain () {
    this.plainAsk = null
  }

  takeWay (way: string) {
    const own = !!this.plainAsk?.ownWifi
    this.plainAsk = null
    if (own) {
      this.writeError = `The password was not sent. ${ownWifiWayText(way, this.name)}`
      return
    }
    this.$emit('encrypted-way', way)
  }

  /** "Send anyway": this one join, once, if the address is still this printer's. */
  async sendPlainly () {
    const ask = this.plainAsk
    this.plainAsk = null
    if (!ask || ask.blocked) return
    const client = this.client
    const found = await this.whoIsThere()
    if (this.gone || client !== this.client) return
    if (found === 'mismatch' || (found !== 'match' && !ask.unconfirmed)) {
      this.writeError = this.notSent(found)
      return
    }
    await this.sendJoin(ask.network, ask.psk, { plainConfirmed: true })
  }

  private whoIsThere (): Promise<PrinterCheck> {
    return this.checkPrinter ? this.checkPrinter().catch(() => 'unknown' as const) : Promise.resolve('match')
  }

  private notSent (found: PrinterCheck): string {
    const why = found === 'mismatch' ? 'This address now reaches a different printer.' : unconfirmedText(this.name)
    return `${why} The password was not sent.`
  }

  private async sendJoin (n: SetupNetwork, psk: string, opts?: PostOptions) {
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
    // Never kept: the printer's NetworkManager is the only place it lives.
    this.password = ''
  }

  async useCable () {
    const rev = this.state?.rev ?? null
    if (await this.write('network', { kind: 'ethernet' })) setLocal({ joinRev: rev })
  }

  cancelJoin () {
    return this.write('network/cancel', {}, { rev: false })
  }

  async skipNetwork () {
    if (await this.write('skip', { step: 'network' })) this.confirmSkip = false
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
  &__title {
    font-size: var(--m3d-text-lg);
    font-weight: var(--m3d-weight-semibold);
    color: var(--m3d-text);
    margin: 0 0 8px;
  }

  &__code {
    margin: 0 0 8px;
    font-size: var(--m3d-text-sm);
    color: var(--m3d-text-muted);

    strong {
      font-family: var(--m3d-font-mono);
      color: var(--m3d-text);
    }
  }

  &__stop {
    margin-bottom: 12px;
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
    align-items: flex-start;
    gap: 8px;
    padding: 0 12px 12px;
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
