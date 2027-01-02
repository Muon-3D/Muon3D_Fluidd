<template>
  <setup-frame
    :screen="id"
    :view="state.view"
    :name="name"
    :ssid="ssid"
    :step="state.step"
    :light="light"
    :characters="state.characters ? code : null"
    :waves="state.waves"
    :line="state.line"
    :arrow="state.arrow"
    :amber="state.amber"
    :display="state.display"
    :class="{ expired: id === 'expired' }"
    @close="go('start')"
  >
    <template
      v-if="id === 'account'"
      #eyebrow
    >
      <div class="optional">
        {{ word('account.optional') }}
      </div>
    </template>
    <template #title>
      {{ title }}
    </template>
    <template
      v-if="state.sub"
      #sub
    >
      {{ word(state.sub) }}
    </template>
    <template
      v-if="!state.characters"
      #body
    >
      <div
        v-if="id === 'found' || id === 'many'"
        class="rows"
      >
        <button
          v-for="(note, i) in nearby"
          :key="note"
          @click="go('code')"
        >
          <i class="dot" />
          <span>{{ name }}{{ i ? ' ' + (i + 1) : '' }}<small>{{ word(note) }}</small></span>
          <i
            class="bars"
            :style="{ '--level': 4 - i }"
          />
        </button>
      </div>
      <ul v-if="id === 'none'">
        <li
          v-for="key in ['on', 'near', 'other']"
          :key="key"
        >
          {{ word('none.' + key) }}
        </li>
      </ul>
      <setup-own-wifi
        v-if="state.view === 'hot' && !state.display"
        :name="name"
        :hint="id === 'nobt' ? '' : id === 'own_like' ? '1234' : 'printer-1234'"
      />
      <div
        v-if="id === 'wifi' || id === 'fixed'"
        class="rows"
      >
        <button
          v-for="n in 3"
          :key="n"
          @click="go('wifipass')"
        >
          {{ n === 1 ? ssid : ssid + ' ' + n }}
          <svg
            width="13"
            height="16"
            aria-hidden="true"
          ><path
            d="M3 7V4a3.5 3.5 0 0 1 7 0v3M1 7h11v8H1z"
            stroke="currentColor"
            fill="none"
          /></svg>
          <i
            class="bars"
            :style="{ '--level': 5 - n }"
          />
        </button>
        <button @click="go('network')">
          {{ word('wifi.other') }}
        </button>
      </div>
      <div
        v-if="id === 'pick'"
        class="rows"
      >
        <button>{{ country }}</button>
      </div>
      <template v-if="state.field">
        <label for="entry">{{ word(state.field === 'name' ? 'name.label' : state.field === 'ssid' ? 'wifi.other' : 'wifi.password') }}</label>
        <div
          class="field"
          :class="{ bad: state.error }"
        >
          <input
            v-if="state.field === 'name'"
            id="entry"
            v-model="name"
          >
          <input
            v-else-if="state.field === 'ssid'"
            id="entry"
            v-model="ssid"
          >
          <template v-else>
            <input
              id="entry"
              v-model="password"
              :type="show ? 'text' : 'password'"
              autocomplete="off"
            >
            <button @click="show = !show">
              {{ word(show ? 'wifi.hide' : 'wifi.show') }}
            </button>
          </template>
        </div>
      </template>
      <div
        v-if="state.error"
        role="alert"
      >
        {{ word(state.error) }}
      </div>
      <div
        v-if="state.bar"
        class="bar"
        :class="state.bar"
        role="progressbar"
        :aria-label="title"
      >
        <i />
      </div>
      <div
        v-if="id === 'link'"
        class="link-code"
      >
        {{ code.slice(0, 4) }}
      </div>
      <div
        v-if="state.note"
        class="note"
      >
        {{ word(state.note) }}
      </div>
    </template>
    <template
      v-if="state.main"
      #main
    >
      <button @click="go(state.main[1])">
        {{ word(state.main[0]) }}
      </button>
    </template>
    <template
      v-if="state.quiet"
      #quiet
    >
      <button
        :class="{ 'setup-secondary': id === 'code' || id === 'account' }"
        @click="go(state.quiet[1])"
      >
        {{ word(state.quiet[0]) }}
      </button>
    </template>
    <template
      v-if="state.link"
      #links
    >
      {{ word(id === 'code' ? 'compare.dark_q' : 'region.line') }}
      <button @click="go(state.link[1])">
        {{ word(state.link[0]) }}
      </button>
    </template>
  </setup-frame>
</template>

<script lang="ts">
import { comparison } from '@/components/muon-setup/comparison'
import { Component, Vue } from 'vue-property-decorator'
import SetupOwnWifi from '@/components/muon-setup/SetupOwnWifi.vue'
import SetupFrame from '@/components/muon-setup/SetupFrame.vue'
import { states } from './states'

const query = new URLSearchParams(location.search)
const sequence = ['start', 'searching', 'found', 'code', 'wifi', 'wifipass', 'joining', 'joined', 'named', 'account', 'ready']
const address = () => {
  const view = query.get('view')
  const state = location.hash.slice(1) || query.get('state') || Object.keys(states).find(key => states[key].view === view) || 'start'
  return Object.keys(states).includes(state) ? state : 'start'
}

@Component({ provide: { comparison }, components: { SetupFrame, SetupOwnWifi } })
export default class SetupHarness extends Vue {
  id = address()
  light = query.get('theme') === 'light'
  name = query.get('name') || 'M1'
  ssid = query.get('ssid') || 'Wi-Fi'
  code = query.get('code') || '0WZKVFJ9'
  country = query.get('country') || 'GB'
  password = '12345678'
  show = false

  get state () { return states[this.id] }
  get title () { return this.state.title === 'name' ? this.name : this.state.title === 'ssid' ? this.ssid : this.word(this.state.title) }
  get nearby () { return this.id === 'found' ? ['found.row'] : ['many.near', 'many.further', 'many.far'] }

  word (key: string) {
    return String(this.$t('app.muon.stage.' + key, {
      name: this.name,
      ssid: this.ssid,
      country: this.country,
      device: 'M1',
      n: 40,
      cable: '1 Gbit/s',
      address: '10.42.0.1/setup',
      end: '1234'
    }))
  }

  go (next: string) { location.hash = next }
  read () { this.show = false; this.id = address() }

  key (e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement) return
    const i = sequence.indexOf(this.id)
    if (e.key === 'ArrowRight') this.go(sequence[i + 1] ?? 'start')
    if (e.key === 'ArrowLeft') this.go(sequence[i - 1] ?? 'start')
  }

  mounted () {
    window.addEventListener('hashchange', this.read)
    window.addEventListener('keydown', this.key)
  }

  beforeDestroy () {
    window.removeEventListener('hashchange', this.read)
    window.removeEventListener('keydown', this.key)
  }
}
</script>

<style scoped>
.optional { color: var(--accent); margin-bottom: 14px; font-size: .875rem; font-weight: 600; }
.rows, ul, ol { margin: 30px 0 0; padding: 0; text-align: left; }
ul { list-style: none; }
ol { padding-left: 1.25rem; }
li { padding: 14px 0; border-top: 1px solid var(--line); }
li::marker { color: var(--accent); font-weight: bold; }
.rows button {
  display: flex; align-items: center; width: 100%; min-height: 66px; gap: 16px;
  border-top: 1px solid var(--line); text-align: left; font-size: 1.125rem;
}
.rows button:last-child { border-bottom: 1px solid var(--line); }
.rows button::after { content: ''; width: 7px; height: 7px; flex: none; transform: rotate(45deg); border: solid var(--muted); border-width: 1.5px 1.5px 0 0; }
.rows small { display: block; color: var(--muted); font-weight: 400; font-size: .875rem; }
.rows svg, .rows span + i { margin-left: auto; flex: none; }
.dot { width: 38px; height: 38px; border: 1px solid var(--line); border-radius: 50%; flex: none; background: radial-gradient(var(--accent) 4px, transparent 5px); }
.bars { width: 20px; height: 16px; flex: none; background: repeating-linear-gradient(90deg, var(--muted) 0 3px, transparent 3px 5px); clip-path: polygon(0 75%,25% 75%,25% 50%,50% 50%,50% 25%,75% 25%,75% 0,100% 0,100% 100%,0 100%); opacity: calc(var(--level) / 4); }
label, .note, [role="alert"] { display: block; font-size: .875rem; margin-top: 14px; color: var(--muted); }
label { text-align: left; margin: 28px 0 10px; }
.field { display: flex; min-height: 60px; border-radius: 16px; padding: 0 14px; background: var(--field); border: 1px solid var(--line); }
input { min-width: 0; flex: 1; font: 500 1.25rem system-ui; color: inherit; background: none; border: none; }
.bad { border-color: var(--warning); }
[role="alert"] { color: var(--warning); }
.link-code { font-size: 4rem; margin-top: 24px; letter-spacing: .14em; }
.expired :deep(.copy .characters) { opacity: .14; filter: blur(3px); }
.bar { margin-top: 36px; background: var(--line); height: 2px; overflow: hidden; }
.bar i { display: block; height: 100%; width: 55%; background: var(--accent); }
.region i { animation: fill 8s linear both; }
.wait i { animation: fill 40s linear reverse both; }
.busy i { animation: slide 3.2s var(--travel) infinite; }
@keyframes fill { from { width: 0; } to { width: 100%; } }
@keyframes slide { from { transform: translateX(-100%); } to { transform: translateX(185%); } }
@media (max-width: 899px), (orientation: portrait) {
  .rows, ul, ol { margin-top: 16px; }
  .rows button { min-height: 54px; font-size: 1rem; }
  li { font-size: .9375rem; padding: 10px 0; }
  label { margin-top: 14px; }
  .field { min-height: 54px; }
}
</style>
