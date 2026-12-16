<template>
  <span v-if="entry">
    <v-btn
      small
      :loading="!!openingKey"
      @click="connectLocal(entry)"
    >
      Connect locally
    </v-btn>
    {{ notice || routeProblem?.line || activationError }}
  </span>
</template>

<script lang="ts">
import { Component, Mixins } from 'vue-property-decorator'
import PrinterEntriesMixin from '@/mixins/printer-entries'
import { cloudState } from '@/services/muon-cloud/state'

// Switch the whole session, including identity and permission checks. Never
// replay a managed write or forward its credentials to a LAN address.
@Component({})
export default class WifiLocalConnection extends Mixins(PrinterEntriesMixin) {
  get entry () {
    const active = this.directory.cloud.find(e => e.active && e.cloud?.id === cloudState.activePrinterId)
    return active && this.localRouteFor(active).kind !== 'none' ? active : null
  }
}
</script>
