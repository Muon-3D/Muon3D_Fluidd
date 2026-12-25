<template>
  <m3-dialog
    :value="value"
    title="Rename printer"
    :persistent="saving"
    :close-disabled="saving"
    @close="close"
  >
    <form
      :id="formId"
      @submit.prevent="save"
    >
      <label class="m3-field">
        <span class="m3-field__label">Name</span>
        <span
          class="m3-field__box"
          :class="{ 'm3-field__box--err': invalid }"
        >
          <input
            v-model="draft"
            type="text"
            :disabled="saving"
            :aria-invalid="invalid ? 'true' : undefined"
            :aria-describedby="invalid ? `${formId}-error` : undefined"
            @input="invalid = false"
          >
        </span>
      </label>
      <div
        v-if="invalid"
        :id="`${formId}-error`"
        class="rename-error"
        role="alert"
      >
        Use 1 to 40 characters.
      </div>
      <div
        v-if="problem"
        class="rename-error"
        role="alert"
      >
        {{ problem.title }}
        <code v-if="problem.reference">{{ problem.reference }}</code>
      </div>
    </form>

    <template #actions>
      <button
        type="button"
        class="cbtn"
        :disabled="saving"
        @click="close"
      >
        Cancel
      </button>
      <button
        type="submit"
        class="cbtn cbtn--primary"
        :form="formId"
        :disabled="saving"
      >
        Save
      </button>
    </template>
  </m3-dialog>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import M3Dialog from '@/components/ui/M3Dialog.vue'
import { cloudApi, CloudError } from '@/services/muon-cloud/api'
import type { InstanceConfig } from '@/store/config/types'

let nextFormId = 0

@Component({ components: { M3Dialog } })
export default class RenamePrinterDialog extends Vue {
  @Prop({ type: Boolean }) readonly value!: boolean
  @Prop({ type: String, required: true }) readonly name!: string
  /** Linked printers use their account ID. Local printers use their saved address. */
  @Prop({ type: String }) readonly printerId?: string
  @Prop({ type: String }) readonly localApiUrl?: string
  /** The saved entry's EndpointId, '' when it has none: two printers saved at one address are told apart by it (KAN-9809). */
  @Prop({ type: String }) readonly localEndpointId?: string

  formId = `rename-printer-${++nextFormId}`
  draft = ''
  saving = false
  invalid = false
  problem: { title: string, reference: string } | null = null

  @Watch('value', { immediate: true })
  reset (open: boolean) {
    if (!open) return
    this.draft = this.name
    this.invalid = false
    this.problem = null
  }

  close () {
    if (!this.saving) this.$emit('input', false)
  }

  async save () {
    if (!this.value || this.saving) return
    const name = this.draft.trim()
    const length = Array.from(name).length
    this.invalid = length < 1 || length > 40
    this.problem = null
    if (this.invalid) return

    this.saving = true
    try {
      if (this.printerId) {
        await cloudApi.renamePrinter(this.printerId, name)
        // The new name replaces the nickname this browser kept for it, or that would still be shown (KAN-13412).
        for (const s of (this.$store?.state?.config?.instances ?? []) as InstanceConfig[]) {
          if (s.ownName && s.endpointId?.toLowerCase() === this.printerId.toLowerCase()) {
            await this.$store.dispatch('config/relocateInstance', { apiUrl: s.apiUrl, sameAs: s.endpointId, changes: { name } })
          }
        }
      } else if (this.localApiUrl) {
        await this.$store.dispatch('config/relocateInstance', {
          apiUrl: this.localApiUrl,
          ...(this.localEndpointId === undefined ? {} : { sameAs: this.localEndpointId }),
          changes: { name }
        })
      } else {
        this.problem = { title: 'This printer could not be renamed.', reference: '' }
        return
      }
      this.$emit('saved', name)
      this.$emit('input', false)
    } catch (error) {
      if (error instanceof CloudError) {
        const { title, code, request_id: requestId } = error.body
        this.problem = {
          title: typeof title === 'string' && title ? title : error.message,
          reference: [code ?? error.code, requestId].filter(value => typeof value === 'string' && value).join(' · ')
        }
      } else {
        this.problem = { title: 'This printer could not be renamed.', reference: '' }
      }
    } finally {
      this.saving = false
    }
  }
}
</script>

<style scoped lang="scss">
.rename-error {
  margin-top: 6px;
  color: var(--m3d-danger);
  font-size: 13px;

  code {
    display: block;
    padding: 0;
    background: none;
    color: var(--m3d-text-muted);
    font-family: var(--m3d-font-mono);
    overflow-wrap: anywhere;
    user-select: text;
  }
}
</style>
