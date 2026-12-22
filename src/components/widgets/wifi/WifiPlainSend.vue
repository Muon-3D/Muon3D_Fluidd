<template>
  <plain-send-dialog
    :printer="printer"
    :ways="ways"
    :blocked="blocked"
    :unconfirmed="unconfirmed"
    :return-to="returnTo"
    @way="take"
    @send="$emit('send')"
    @cancel="$emit('cancel')"
  />
</template>

<script lang="ts">
import { Component, Mixins, Prop } from 'vue-property-decorator'
import PlainSendDialog from './PlainSendDialog.vue'
import PrinterEntriesMixin, { routeButtonsOf } from '@/mixins/printer-entries'
import { openOnNetwork } from '@/services/muon-cloud/connect-in-place'
import { mayTrySecureName, reachSecureName, secureNameOf } from '@/services/secure-origin/hosted'
import { findSecureOrigin, secureUrl } from '@/services/secure-origin'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { EventBus } from '@/eventBus'
import { USE_BLUETOOTH, USE_SECURE_ADDRESS, type EncryptedWay } from '@/services/wifi/plain-send'

/**
 * The plain-send question for the printer Control is on, with the encrypted ways to it that are there now (KAN-12698):
 * its secure name, once it has answered, and Bluetooth.
 */
@Component({ components: { PlainSendDialog } })
export default class WifiPlainSend extends Mixins(PrinterEntriesMixin) {
  @Prop({ type: String, required: true })
  readonly printer!: string

  @Prop({ type: Boolean })
  readonly blocked!: boolean

  @Prop({ type: Boolean })
  readonly unconfirmed!: boolean

  @Prop({ default: null })
  readonly returnTo!: HTMLElement | null

  /** The printer's secure name, once this browser has reached it. */
  secureName: string | null = null

  /** On the printer's own http page: its secure address, proven to answer this browser. */
  secureOrigin: string | null = null

  get entry (): DirectoryEntry | null {
    const d = this.directory
    return d.cloud.find(e => e.active) ?? d.local.find(e => e.active) ?? null
  }

  get bluetooth () {
    return this.entry ? routeButtonsOf(this.entry).find(b => b.route === 'ble' && !b.active) ?? null : null
  }

  get ways (): EncryptedWay[] {
    const ways: EncryptedWay[] = []
    if (this.secureName || this.secureOrigin) ways.push({ id: 'secure', label: USE_SECURE_ADDRESS })
    if (this.bluetooth) ways.push({ id: 'bluetooth', label: USE_BLUETOOTH })
    return ways
  }

  async created () {
    if (window.location.protocol === 'http:') {
      this.secureOrigin = await findSecureOrigin().catch(() => null)
      return
    }
    const e = this.entry
    if (!e?.cloud || !mayTrySecureName()) return
    const name = secureNameOf(e.cloud) ?? secureNameOf({ secure_name: e.beside?.secureName })
    if (!name || name === window.location.hostname) return
    if (await reachSecureName(name).catch(() => false)) this.secureName = name
  }

  async take (way: string) {
    const e = this.entry
    const bluetooth = this.bluetooth
    const name = this.secureName
    this.$emit('cancel')
    if (way === 'secure' && this.secureOrigin) {
      window.location.assign(secureUrl(this.secureOrigin))
      return
    }
    if (!e) return
    const failed = () => EventBus.$emit(`Couldn't connect to ${this.printer} that way.`, { type: 'error', timeout: 8000 })
    try {
      if (way === 'bluetooth' && bluetooth) {
        if (await this.onAction(e, bluetooth.id) === false) failed()
      } else if (way === 'secure' && name && e.cloud) {
        if (!(await openOnNetwork({ name, label: e.name, printerId: e.cloud.id })).opened) failed()
      }
    } catch {
      failed()
    }
  }
}
</script>
