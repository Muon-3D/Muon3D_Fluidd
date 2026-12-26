<template>
  <div
    v-if="problem"
    class="route-problem"
    role="alert"
    data-tid="route-problem"
  >
    <printer-access-request
      v-if="problem?.access"
      :printer-id="problem.access.printerId"
      @sign-in="$emit('sign-in')"
    />
    <template v-else-if="problem">
      <p
        class="route-problem__line"
        data-tid="route-problem-line"
      >
        {{ problem.line }}
      </p>
      <p
        v-if="problem.detail"
        class="route-problem__line"
        data-tid="route-problem-detail"
      >
        {{ problem.detail }}
      </p>
      <div class="route-problem__buttons">
        <button
          v-for="c in problem.choices"
          :key="c.id"
          type="button"
          class="route-problem__btn"
          :data-tid="`route-choice-${c.id}`"
          @click="choose(c.id)"
        >
          {{ c.label }}
        </button>
      </div>
    </template>
    <link-printer-dialog
      v-if="linking"
      v-model="linking"
      :initial-printer-id="problem?.linkId"
    />
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import PrinterAccessRequest from '@/components/share/PrinterAccessRequest.vue'

export interface RouteProblem {
  line: string;
  detail?: string;
  /** The printer the 'link' choice links. */
  linkId?: string;
  access?: { printerId: string | null };
  choices: Array<{ id: string, label: string }>;
}

/**
 * Said when a printer would not open: what failed, and the other ways as buttons (nothing switches by itself).
 */
@Component({ components: { PrinterAccessRequest, LinkPrinterDialog: () => import('@/components/muon-cloud/LinkPrinterDialog.vue') } })
export default class PrinterRouteProblem extends Vue {
  @Prop({ default: null }) readonly problem!: RouteProblem | null

  linking = false

  choose (id: string) {
    if (id === 'link') this.linking = true
    else this.$emit('choose', id)
  }
}
</script>

<style lang="scss" scoped>
  .route-problem {
    margin: 8px 0;
    font-size: 14px;
    scroll-margin: 96px;
  }

  .route-problem__line {
    margin: 0 0 6px;
  }

  .route-problem__buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .route-problem__btn {
    padding: 6px 12px;
    border: 1px solid currentcolor;
    border-radius: 8px;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
</style>
