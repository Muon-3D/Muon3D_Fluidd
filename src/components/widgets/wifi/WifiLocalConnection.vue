<template>
  <span v-if="entry">
    <v-btn
      small
      :loading="!!openingKey"
      @click="connectLocal(entry)"
    >
      Connect locally
    </v-btn>
    <printer-access-request
      v-if="routeProblem?.access"
      :printer-id="routeProblem.access.printerId"
    />
    <template v-else>{{ notice || routeProblem?.line || activationError }}</template>
  </span>
</template>

<script lang="ts">
import { Component, Mixins } from 'vue-property-decorator'
import PrinterAccessRequest from '@/components/share/PrinterAccessRequest.vue'
import PrinterEntriesMixin from '@/mixins/printer-entries'
import { cloudState } from '@/services/muon-cloud/state'

// Switch the whole session, including identity and permission checks. Never
// replay a managed write or forward its credentials to a LAN address.
@Component({ components: { PrinterAccessRequest } })
export default class WifiLocalConnection extends Mixins(PrinterEntriesMixin) {
  get entry () {
    const active = this.directory.cloud.find(e => e.active && e.cloud?.id === cloudState.activePrinterId)
    return active && this.localRouteFor(active).kind !== 'none' ? active : null
  }
}
</script>
