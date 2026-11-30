<template>
  <v-navigation-drawer
    v-model="open"
    app
    right
    clipped
    temporary
    width="300"
    dense
  >
    <v-list
      v-if="socketConnected && authenticated"
      dense
    >
      <v-subheader>{{ instanceName }}</v-subheader>
      <v-divider />
      <system-commands @click="open = false" />
    </v-list>

    <printer-switcher
      :visible="!!open"
      @click="open = false"
    />

    <system-layout
      v-if="socketConnected && authenticated"
      @click="open = false"
    />

    <app-user-menu
      v-if="socketConnected && authenticated && supportsAuth"
      @click="open = false"
    />
  </v-navigation-drawer>
</template>

<script lang="ts">
import { Component, Mixins, VModel } from 'vue-property-decorator'

import StateMixin from '@/mixins/state'
import PrinterSwitcher from '@/components/muon-cloud/PrinterSwitcher.vue'

@Component({ components: { PrinterSwitcher } })
export default class AppToolsDrawer extends Mixins(StateMixin) {
  @VModel({ type: Boolean })
    open?: boolean

  get supportsAuth () {
    return this.$store.getters['server/componentSupport']('authorization')
  }

  get supportsHistory () {
    return this.$store.getters['server/componentSupport']('history')
  }

  get instanceName () {
    return this.$store.getters['config/getDisplayName'] as string
  }

  get serverInfo () {
    return this.$store.getters['server/getInfo']
  }

  get hasUpdates () {
    return this.$store.getters['version/hasUpdates']
  }
}
</script>
