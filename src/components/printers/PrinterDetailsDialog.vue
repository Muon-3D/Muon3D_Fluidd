<template>
  <m3-dialog
    :value="true"
    title="Printer details"
    @close="$emit('close')"
  >
    <dl class="printer-details">
      <dt>Name</dt>
      <dd>{{ name }}</dd>
      <template v-if="suffix">
        <dt>Suffix</dt>
        <dd>{{ suffix }}</dd>
      </template>
      <template v-if="model">
        <dt>Model</dt>
        <dd>{{ model }}</dd>
      </template>
      <dt>Status</dt>
      <dd>{{ status }}</dd>
      <template v-if="host">
        <dt>Network host</dt>
        <dd>{{ host }}</dd>
      </template>
      <template v-if="sharedBy">
        <dt>Shared by</dt>
        <dd>{{ sharedBy }}</dd>
      </template>
    </dl>
  </m3-dialog>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import M3Dialog from '@/components/ui/M3Dialog.vue'

@Component({ components: { M3Dialog } })
export default class PrinterDetailsDialog extends Vue {
  @Prop({ type: String, required: true }) readonly name!: string
  @Prop({ type: String, required: true }) readonly status!: string
  @Prop(String) readonly suffix?: string | null
  @Prop(String) readonly model?: string
  @Prop(String) readonly host?: string | null
  @Prop(String) readonly sharedBy?: string | null
}
</script>

<style lang="scss" scoped>
.printer-details {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 12px 20px;

  dt { color: var(--m3d-text-muted); }
  dd { margin: 0; overflow-wrap: anywhere; }
}
</style>
