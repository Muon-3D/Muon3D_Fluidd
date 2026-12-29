<template>
  <header :data-muon-bar="options.product">
    <div
      key="start"
      ref="start"
    />
    <slot />
    <div
      key="end"
      ref="end"
    />
  </header>
</template>

<script lang="ts">
import { defineComponent, getCurrentInstance, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import { mountHeader, type HeaderOptions } from '@/services/suite/header'

export default defineComponent({
  name: 'SiteHeader',
  props: { options: { type: Object as PropType<HeaderOptions>, required: true } },
  setup (props) {
    const vm = getCurrentInstance()!.proxy
    const start = ref<HTMLElement>()
    const end = ref<HTMLElement>()
    let header: ReturnType<typeof mountHeader>
    onMounted(() => { header = mountHeader(start.value!, end.value!, props.options) })
    watch(() => props.options, next => header.replace(next))
    watch(() => vm.$route?.path, () => header.close())
    onBeforeUnmount(() => header.destroy())
    return { start, end }
  }
})
</script>
