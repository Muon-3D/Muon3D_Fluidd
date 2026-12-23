<template>
  <m3-dialog
    :value="true"
    :title="title"
    :max-width="440"
    close-label="Close"
    data-tid="plain-send"
    :aria-describedby="textId"
    @close="$emit('cancel')"
  >
    <div :id="textId">
      <p
        class="m3-dlg__text"
        data-tid="plain-send-text"
      >
        {{ text }}
      </p>
      <p
        v-if="unconfirmed"
        class="m3-dlg__text"
        data-tid="plain-send-unconfirmed"
      >
        {{ unconfirmedLine }}
      </p>
    </div>
    <p
      v-if="blocked"
      class="m3-dlg__text"
      data-tid="plain-send-blocked"
    >
      {{ blockedText }}
    </p>

    <!-- Cancel, then "Send anyway", then the safer ways: the phone's frame stacks them bottom-up, so safer is on top. -->
    <template #actions>
      <button
        type="button"
        class="cbtn cbtn--ghost"
        data-tid="plain-send-cancel"
        @click="$emit('cancel')"
      >
        Cancel
      </button>
      <button
        v-if="!blocked"
        type="button"
        class="cbtn"
        data-tid="plain-send-anyway"
        @click="$emit('send')"
      >
        {{ anyway }}
      </button>
      <button
        v-for="way in ways"
        :key="way.id"
        type="button"
        class="cbtn cbtn--primary"
        :data-tid="`plain-send-way-${way.id}`"
        @click="$emit('way', way.id)"
      >
        {{ way.label }}
      </button>
    </template>
  </m3-dialog>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import M3Dialog from '@/components/ui/M3Dialog.vue'
import { OWN_WIFI_TITLE, ownWifiText, PLAIN_SEND_ANYWAY, PLAIN_SEND_BLOCKED, PLAIN_SEND_TITLE, plainSendText, unconfirmedText, type EncryptedWay } from '@/services/wifi/plain-send'

let shown = 0

/**
 * "Are you sure?" before a Wi-Fi password goes without encryption (KAN-12698). Mounted only while it asks, so it can
 * remember nothing: every send asks again. The focus starts on the title (M3Dialog), so no key answers it by accident.
 */
@Component({ components: { M3Dialog } })
export default class PlainSendDialog extends Vue {
  @Prop({ type: String, required: true })
  readonly printer!: string

  /** The encrypted ways there right now; they are offered first. */
  @Prop({ type: Array, default: () => [] })
  readonly ways!: EncryptedWay[]

  /** The browser itself forbids the plain request: there is no "Send anyway". */
  @Prop({ type: Boolean })
  readonly blocked!: boolean

  /** The address did not say it is this printer: said before the yes. */
  @Prop({ type: Boolean })
  readonly unconfirmed!: boolean

  /** Where the focus goes when the question closes; what had it when it opened, otherwise. */
  @Prop({ default: null })
  readonly returnTo!: HTMLElement | null

  /** On the printer's own Wi-Fi: 'sealed' or 'readable' chooses that question's words instead. */
  @Prop({ type: String, default: '' })
  readonly ownWifi!: '' | 'sealed' | 'readable'

  readonly textId = `plain-send-text-${++shown}`
  private opener: HTMLElement | null = null

  created () {
    this.opener = this.returnTo ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
  }

  beforeDestroy () {
    const target = this.opener
    // After the dialog has gone: it would take the focus back otherwise.
    if (target) setTimeout(() => { if (target.isConnected) target.focus() })
  }

  get unconfirmedLine (): string {
    return unconfirmedText(this.printer)
  }

  get title (): string {
    return this.ownWifi ? OWN_WIFI_TITLE : PLAIN_SEND_TITLE
  }

  readonly anyway = PLAIN_SEND_ANYWAY
  readonly blockedText = PLAIN_SEND_BLOCKED

  get text (): string {
    return this.ownWifi ? ownWifiText(this.printer, this.ownWifi === 'sealed') : plainSendText(this.printer)
  }
}
</script>
