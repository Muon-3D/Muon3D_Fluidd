<template>
  <main class="setup-find">
    <span class="muon-wordmark">MUON3D</span>
    <h1>Set up your M1</h1>
    <template v-if="!finding">
      <p>Turn on the new printer and join its network.</p>
      <router-link
        class="lib-btn lib-btn--pri"
        :to="{ path: '/setup/find', query: $route.query }"
      >
        Set up here
      </router-link>
    </template>
    <p
      v-else-if="looking"
      role="status"
    >
      Looking for new printers on this network…
    </p>
    <template v-else-if="choices.length">
      <p>Which printer do you want to set up?</p>
      <button
        v-for="printer in choices"
        :key="printer.id"
        type="button"
        class="lib-btn"
        @click="choose(printer)"
      >
        Set up {{ printer.name }} · {{ printer.id.slice(-4).toUpperCase() }}
      </button>
    </template>
    <p
      v-else-if="unnamed"
      role="status"
    >
      Join its Wi-Fi to set it up.
    </p>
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
import { refreshCloudNearby } from '@/services/muon-cloud/discovery'
import { findNewPrinters, type SetupTarget } from '@/services/muon-setup/find'
import { noteFoundNew } from '@/services/muon-setup/waiting'

/** KAN-14760: finds a new printer and hands over to its own set-up page. Nothing of a set-up is sent from here. */
@Component({})
export default class SetupFind extends Vue {
  choices: SetupTarget[] = []
  looking = false
  /** The chosen printer named no set-up page. */
  unnamed = false
  private lookup: AbortController | null = null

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
    const signal = this.lookup?.signal
    this.choices = []
    this.looking = true
    const [current] = await findNewPrinters(target.id, signal)
    if (signal?.aborted) return
    this.looking = false
    if (current?.id !== target.id || current.origin !== target.origin || current.name !== target.name) return
    if (!current.suffix) {
      this.unnamed = true
      return
    }
    noteFoundNew(current.origin, current.suffix, current.id)
    this.$router.push({ path: `/printers/new/${current.suffix}`, query: { p: current.id } }).catch(() => undefined)
  }

  leave () {
    this.lookup?.abort()
    this.choices = []
    this.unnamed = false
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
