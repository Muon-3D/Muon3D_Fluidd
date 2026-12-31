<template>
  <div>
    <template v-if="klippyConnected">
      <v-tooltip bottom>
        <template #activator="{ on, attrs }">
          <app-btn
            v-bind="attrs"
            block
            color="primary"
            class="mb-2"
            v-on="on"
            data-tid="system-control-restart"
            @click="askOnSystem('klipper')"
          >
            {{ $t('app.general.btn.restart_service_klipper') }}
          </app-btn>
        </template>
        <span>{{ $t('app.general.tooltip.reload_klipper') }}</span>
      </v-tooltip>

      <v-tooltip bottom>
        <template #activator="{ on, attrs }">
          <app-btn
            v-bind="attrs"
            block
            color="primary"
            class="mb-2"
            v-on="on"
            data-tid="system-control-firmware-restart"
            @click="askOnSystem('boards')"
          >
            {{ $t('app.general.btn.restart_firmware') }}
          </app-btn>
        </template>
        <span>{{ $t('app.general.tooltip.reload_restart_klipper') }}</span>
      </v-tooltip>
    </template>

    <template v-else>
      <v-tooltip bottom>
        <template #activator="{ on, attrs }">
          <app-btn
            v-bind="attrs"
            block
            color="primary"
            class="mb-2"
            v-on="on"
            data-tid="system-control-service-restart"
            @click="askOnSystem('klipper')"
          >
            {{ $t('app.general.btn.restart_service_klipper') }}
          </app-btn>
        </template>
        <span>{{ $t('app.general.tooltip.restart_klipper') }}</span>
      </v-tooltip>
    </template>

    <p
      v-if="commandRefusal"
      role="alert"
      class="system-control__refusal"
      data-tid="system-control-refusal"
    >
      {{ commandRefusal }}
    </p>

    <app-btn
      block
      class="me-2 mb-2"
      @click="getKlippyLog()"
    >
      <v-icon
        left
        small
      >
        $download
      </v-icon>
      Klippy.log
    </app-btn>

    <app-btn
      block
      class="me-2"
      @click="getMoonrakerLog()"
    >
      <v-icon
        left
        small
      >
        $download
      </v-icon>
      Moonraker.log
    </app-btn>
  </div>
</template>

<script lang="ts">
import { Component, Mixins } from 'vue-property-decorator'
import FilesMixin from '@/mixins/files'
import TypedCommandsMixin from '@/mixins/typed-commands'
import { leadToSystem } from '@/services/system/lead'
import type { RestartRowId } from '@/services/system/restart'

@Component({})
export default class SystemControl extends Mixins(TypedCommandsMixin, FilesMixin) {
  /**
   * A restart from this card is asked about on the System page, as from everywhere else, whatever the printer is doing
   * (KAN-15328). Restart Klipper and the Klipper service lead to Klipper's question, the firmware restart to the boards'.
   */
  async askOnSystem (row: RestartRowId) {
    // Who may not send commands is told so at the press, in the command bar's words. Why the System page was not reached
    // is said on the card too.
    this.commandRefusal = this.commandControlAvailable ? '' : `Not sent. ${this.noControlReason}`
    if (this.commandRefusal) return
    this.commandRefusal = await leadToSystem(this.$router, this.$store.state.config?.apiUrl, row)
  }

  getKlippyLog () {
    this.downloadFile('klippy.log', '')
  }

  getMoonrakerLog () {
    this.downloadFile('moonraker.log', '')
  }
}
</script>

<style lang="scss" scoped>
  .system-control__refusal {
    margin: 0 0 8px;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }
</style>
