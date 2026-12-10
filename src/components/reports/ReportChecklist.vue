<template>
  <div class="report-checklist">
    <ul
      class="report-checklist__list"
      data-tid="report-checklist"
    >
      <li
        v-for="row in rows"
        :key="row.tid"
        class="report-checklist__row"
        :data-tid="row.tid"
      >
        <frame-icon
          name="check"
          class="report-checklist__tick"
        />
        <span class="report-checklist__label">{{ row.label }}</span>
        <button
          v-if="row.lines"
          type="button"
          class="report-checklist__view"
          :aria-expanded="expanded ? 'true' : 'false'"
          aria-controls="report-lines"
          data-tid="report-view-lines"
          @click="$emit('update:expanded', !expanded)"
        >
          {{ expanded ? 'Hide' : 'View' }}
        </button>
        <template v-else>
          <span
            class="report-checklist__value"
            :title="row.value"
          >{{ row.value }}</span>
          <button
            v-if="row.detail"
            type="button"
            class="report-checklist__view report-checklist__view--inline"
            :aria-expanded="openDetail === row.tid ? 'true' : 'false'"
            :aria-controls="`${row.tid}-text`"
            :data-tid="`report-view-${row.tid.replace('report-row-', '')}`"
            @click="openDetail = openDetail === row.tid ? null : row.tid"
          >
            {{ openDetail === row.tid ? 'Hide' : 'View' }}
          </button>
        </template>
        <pre
          v-if="row.detail && openDetail === row.tid"
          :id="`${row.tid}-text`"
          class="report-checklist__lines report-checklist__detail"
          tabindex="0"
          :aria-label="`${row.label} that will be sent`"
          :data-tid="`${row.tid}-text`"
        >{{ row.detail }}</pre>
      </li>
    </ul>
    <pre
      v-if="expanded"
      id="report-lines"
      class="report-checklist__lines"
      tabindex="0"
      aria-label="Console lines that will be sent"
      data-tid="report-lines"
    >{{ lines.length ? lines.join('\n') : 'No console lines yet.' }}</pre>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'

export interface ChecklistRow {
  tid: string;
  label: string;
  value?: string;
  /** The row whose button shows the console lines. */
  lines?: boolean;
  /** The exact text behind the row: a View button shows it. */
  detail?: string;
}

/** "What we'll send" (11.2): one tick, one label and one value per thing that leaves the browser. */
@Component({})
export default class ReportChecklist extends Vue {
  @Prop({ type: Array, required: true })
  readonly rows!: ChecklistRow[]

  @Prop({ type: Array, default: () => [] })
  readonly lines!: string[]

  @Prop({ type: Boolean })
  readonly expanded!: boolean

  openDetail: string | null = null
}
</script>

<style lang="scss" scoped>
.report-checklist {
  display: flex;
  flex-direction: column;
  gap: 8px;

  &__list {
    margin: 0;
    padding: 0 14px;
    list-style: none;
    border-radius: 16px;
    background: var(--m3d-fill-2);
  }

  &__row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    min-height: 40px;
    font-size: 14px;

    & + & {
      border-top: 0.5px solid var(--m3d-border);
    }
  }

  &__tick {
    flex: none;
    width: 16px;
    height: 16px;
    color: var(--m3d-success);
  }

  &__label {
    flex: none;
    color: var(--m3d-text);
  }

  &__value {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-align: right;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--m3d-text-muted);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }

  &__view {
    margin-left: auto;
    min-width: 24px;
    min-height: 24px;
    padding: 0;
    border: 0;
    background: none;
    color: color-mix(in srgb, var(--m3d-accent) 80%, var(--m3d-text));
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  &__view--inline {
    margin-left: 0;
  }

  &__lines {
    max-height: 220px;
    margin: 0;
    padding: 10px 12px;
    overflow: auto;
    border-radius: 10px;
    background: var(--m3d-fill-2);
    color: var(--m3d-text);
    font-family: var(--m3d-font-mono);
    font-size: 12px;
    line-height: 1.45;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  &__detail {
    flex: 1 0 100%;
    margin: 4px 0 10px;
  }
}
</style>
