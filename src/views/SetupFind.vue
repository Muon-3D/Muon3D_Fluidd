<template>
  <main class="setup-find">
    <span class="muon-wordmark">MUON3D</span>
    <h1>{{ selected ? selected.name : 'Set up your M1' }}</h1>
    <template v-if="!finding">
      <p>Turn on the new printer and join its network.</p>
      <router-link
        class="lib-btn lib-btn--pri"
        :to="{ path: '/setup/find', query: $route.query }"
      >
        Set up here
      </router-link>
    </template>
    <setup-wifi-steps
      v-else-if="selected && client"
      :key="selected.id"
      :client="client"
      auto-start
      :check-printer="checkPrinter"
      data-tid="setup-find-walk"
    />
    <p
      v-else-if="looking"
      role="status"
    >
      Looking for new printers on this network…
    </p>
    <template v-else-if="choices.length">
      <p v-if="!plainChoice">
        Which printer do you want to set up?
      </p>
      <p v-else>
        This connection isn't encrypted. Others on this network could see or change what's sent.
      </p>
      <button
        v-for="printer in choices"
        :key="printer.id"
        type="button"
        class="lib-btn"
        @click="choose(printer)"
      >
        {{ plainChoice ? 'Continue without encryption' : 'Set up' }} {{ printer.name }} · {{ printer.id.slice(-4).toUpperCase() }}
      </button>
    </template>
    <template v-else>
      <p role="status">
        Couldn't verify a new printer. Check that it's on and connected to the same network, or join its Wi-Fi to set it up.
      </p>
      <button
        class="lib-btn"
        type="button"
        @click="look"
      >
        Try again
      </button>
    </template>
    <a href="/">All printers</a>
  </main>
</template>

<script lang="ts">
import { Component, Vue, Watch } from 'vue-property-decorator'
import SetupWifiSteps from '@/components/muon-setup/SetupWifiSteps.vue'
import { refreshCloudNearby, setupIdentity } from '@/services/muon-cloud/discovery'
import { findNewPrinters, type SetupTarget } from '@/services/muon-setup/find'
import { setupClientFor } from '@/services/muon-setup/route'
import { resetSetupState } from '@/services/muon-setup/state'
import type { SetupClient } from '@/services/muon-setup/client'

@Component({ components: { SetupWifiSteps } })
export default class SetupFind extends Vue {
  selected: SetupTarget | null = null
  choices: SetupTarget[] = []
  looking = false
  client: SetupClient | null = null
  private lookup: AbortController | null = null

  get plainChoice () {
    return this.choices.length === 1 && this.choices[0].origin.startsWith('http:')
  }

  get finding () {
    return this.$route.name === 'setup-find'
  }

  @Watch('$route.fullPath', { immediate: true })
  async look () {
    this.leave()
    if (!this.finding) return
    const lookup = this.lookup = new AbortController()
    this.looking = true
    try {
      await refreshCloudNearby()
      if (lookup.signal.aborted) return
      const { p, id } = this.$route.query
      if (id !== undefined && (typeof id !== 'string' || !/^[0-9a-f]{4}$/i.test(id))) return
      if (p !== undefined && (!p || typeof p !== 'string')) return
      const found = await findNewPrinters(p ?? '', lookup.signal, id)
      if (lookup.signal.aborted) return
      this.choices = found
    } finally {
      if (!lookup.signal.aborted) this.looking = false
    }
  }

  async choose (target: SetupTarget) {
    if (!this.choices.includes(target)) return
    if (this.choices.length > 1 && target.origin.startsWith('http:')) {
      this.choices = [target]
      return
    }
    const signal = this.lookup?.signal
    this.choices = []
    this.looking = true
    const [current] = await findNewPrinters(target.id, signal)
    if (signal?.aborted) return
    this.looking = false
    if (current?.id === target.id && current.origin === target.origin && current.name === target.name) this.begin(current)
  }

  begin (target: SetupTarget) {
    resetSetupState()
    this.selected = target
    this.client = setupClientFor({ kind: 'lan', origin: target.origin, suffix: '' })
    this.client.start()
  }

  async checkPrinter (): Promise<'unknown' | 'match' | 'mismatch'> {
    const target = this.selected
    if (!target) return 'unknown'
    const identity = await setupIdentity(target.origin, this.lookup?.signal)
    if (typeof identity?.endpoint_id !== 'string') return 'unknown'
    return this.selected === target && identity.endpoint_id.toLowerCase() === target.id ? 'match' : 'mismatch'
  }

  leave () {
    this.lookup?.abort()
    this.client?.stop()
    this.client = null
    this.selected = null
    this.choices = []
  }

  beforeDestroy () {
    this.leave()
  }
}
</script>

<style scoped>
.setup-find {
  max-width: 32rem;
  margin: 0 auto;
  padding: 3rem 1.25rem;
  display: grid;
  gap: 1.25rem;
}
</style>
