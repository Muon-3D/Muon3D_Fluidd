<template>
  <m3-dialog
    :value="true"
    :title="title"
    :max-width="440"
    close-label="Close"
    data-tid="plain-send"
    @close="$emit('cancel')"
  >
    <p
      class="m3-dlg__text"
      data-tid="plain-send-text"
    >
      {{ text }}
    </p>
    <p
      v-if="blocked"
      class="m3-dlg__text"
      data-tid="plain-send-blocked"
    >
      {{ blockedText }}
    </p>

    <template #actions>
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
        type="button"
        class="cbtn cbtn--ghost"
        data-tid="plain-send-cancel"
        @click="$emit('cancel')"
      >
        Cancel
      </button>
    </template>
  </m3-dialog>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import M3Dialog from '@/components/ui/M3Dialog.vue'
import { PLAIN_SEND_ANYWAY, PLAIN_SEND_BLOCKED, PLAIN_SEND_TITLE, plainSendText, type EncryptedWay } from '@/services/wifi/plain-send'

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

  readonly title = PLAIN_SEND_TITLE
  readonly anyway = PLAIN_SEND_ANYWAY
  readonly blockedText = PLAIN_SEND_BLOCKED

  get text (): string {
    return plainSendText(this.printer)
  }
}
</script>
