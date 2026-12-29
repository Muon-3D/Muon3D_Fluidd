<template>
  <span class="printer-state">
    <AStatePill :kind="row.pill" />
    <span
      v-if="time"
      class="printer-state__timer"
      :class="{ 'printer-state__timer--card': card }"
      data-tid="printer-timer"
      title="Estimated time remaining"
    >{{ time }} <small>left<template v-if="finish"> · done {{ finish }}</template></small></span>
    <span
      v-else-if="row.note && (card || row.note !== row.subLine)"
      class="printer-state__note"
    >{{ row.note }}</span>
  </span>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, ref, watch, type PropType } from 'vue'
import { doneClock, type PrinterDisplayRow } from '../../services/account-models'
import AStatePill from '../../ui/AStatePill.vue'

export default defineComponent({
  name: 'PrinterState',
  components: { AStatePill },
  props: { card: Boolean, row: { type: Object as PropType<PrinterDisplayRow>, required: true } },
  setup (props) {
    const left = ref(0)
    let timer: ReturnType<typeof setInterval> | undefined

    function stop () {
      clearInterval(timer)
      timer = undefined
    }

    watch(() => props.row, row => {
      stop()
      left.value = row.leftSeconds ?? 0
      if (row.pill !== 'printing' || !left.value) return
      const end = row.observedAt + left.value * 1000
      function tick () {
        left.value = Math.ceil((end - Date.now()) / 1000)
        if (left.value <= 0) stop()
      }
      tick()
      if (left.value > 0) timer = setInterval(tick, 1000)
    }, { immediate: true })
    onBeforeUnmount(stop)

    const time = computed(() => {
      const s = left.value
      if (s <= 0) return ''
      const minutes = Math.floor(s % 3600 / 60)
      return `${Math.floor(s / 3600)}:${String(minutes).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
    })
    const finish = computed(() => props.card && props.row.pill === 'printing' && props.row.leftSeconds
      ? doneClock(props.row.leftSeconds, props.row.observedAt)
      : '')
    return { time, finish }
  }
})
</script>

<style scoped>
.printer-state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  min-width: 0;
}

.printer-state__timer {
  font: 500 13px / 16px var(--m3d-font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.printer-state__note,
.printer-state__timer small {
  font: 400 11.5px / 1.3 var(--m3d-font-sans);
  color: var(--m3d-text-muted);
}

.printer-state__timer--card {
  position: absolute;
  top: 14px;
  right: 14px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  padding: 5px 10px 6px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-surface);
  font-size: 15px;
  line-height: 19px;
}

.printer-state__timer--card small {
  font: 500 10px / 13px var(--m3d-font-mono);
}
</style>
