<template>
  <div
    v-if="question"
    class="home-note"
    role="status"
    data-tid="same-printer-question"
  >
    <p class="same__line">
      <template v-if="question.why === 'named'">
        You saved this printer as {{ savedAs }}. It calls itself {{ question.name }}.
        <b>Is it the same printer?</b>
      </template>
      <template v-else-if="question.why === 'there'">
        <b>Is this {{ question.name || 'your printer' }}?</b>
        You saved {{ savedAs }}. An address can pass to another printer, and the one there now
        {{ question.name ? `says it's ${question.name}` : "doesn't say its name" }}.
      </template>
      <template v-else>
        <b>Is this the same printer?</b>
        You saved {{ savedAs }}. {{ product }} also knows {{ question.name }}, at another address.
      </template>
    </p>
    <button
      type="button"
      class="btn btn--sm"
      data-tid="same-printer-yes"
      @click="yes"
    >
      Yes, the same one
    </button>
    <button
      type="button"
      class="btn btn--sm"
      data-tid="same-printer-no"
      @click="no"
    >
      No, two printers
    </button>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { savedName } from '@/services/muon-cloud/directory'
import { notSameAs, sameAs, type SamePrinterQuestion as Question } from '@/services/muon-cloud/same-printer'
import { PRODUCT_FULL } from '@/services/suite/product-name'

/** KAN-13412: an old saved entry that may be a printer in the list. One at a time, and never again once answered. */
@Component({})
export default class SamePrinterQuestion extends Vue {
  readonly product = PRODUCT_FULL

  @Prop({ type: Array, default: () => [] })
  readonly questions!: Question[]

  get question (): Question | null {
    return this.questions[0] ?? null
  }

  get savedAs (): string {
    if (!this.question) return ''
    const { saved, host } = this.question
    const name = savedName(saved.ownName === undefined ? saved : { ...saved, name: saved.ownName })
    if (this.question.why === 'named') return name
    return name && !host.startsWith(name) ? `${name} at ${host}` : host
  }

  yes () {
    if (this.question) this.$store.dispatch('config/relocateInstance', sameAs(this.question.saved, this.question.id, this.question.name))
  }

  no () {
    if (this.question) this.$store.dispatch('config/relocateInstance', notSameAs(this.question.saved, this.question.id))
  }
}
</script>

<style lang="scss" scoped>
  .same__line {
    margin: 0 0 8px;
  }
</style>
