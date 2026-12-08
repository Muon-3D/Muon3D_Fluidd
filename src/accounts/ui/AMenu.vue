<template>
  <div
    ref="root"
    class="a-menu"
  >
    <div
      class="a-menu__trigger"
      @click="toggle"
      @keydown.esc="close"
    >
      <slot
        name="trigger"
        :open="open"
        :toggle="toggle"
      />
    </div>
    <div
      v-if="open"
      class="a-menu__panel"
      :style="{ minWidth: width + 'px' }"
      role="menu"
      :aria-label="label"
      @keydown.esc.stop="close"
    >
      <slot :close="close" />
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, onBeforeUnmount, onMounted, ref } from 'vue'

export default defineComponent({
  name: 'AMenu',
  props: {
    label: { type: String, required: true },
    width: { type: Number, default: 220 }
  },
  setup () {
    const open = ref(false)
    const root = ref<HTMLElement>()

    function toggle () {
      open.value = !open.value
    }

    function close () {
      open.value = false
    }

    function onDocClick (event: MouseEvent) {
      if (!open.value || !root.value) return
      if (!root.value.contains(event.target as Node)) open.value = false
    }

    onMounted(() => document.addEventListener('click', onDocClick))
    onBeforeUnmount(() => document.removeEventListener('click', onDocClick))

    return { open, root, toggle, close }
  }
})
</script>

<style scoped>
.a-menu {
  position: relative;
  display: inline-flex;
}

.a-menu__panel {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 40;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px;
  border-radius: var(--m3d-radius-float);
  background: var(--m3d-glass-thick);
  backdrop-filter: var(--m3d-glass-filter);
  box-shadow: var(--m3d-glass-rim), var(--m3d-glass-edge), var(--m3d-shadow-float);
  color: var(--m3d-text);
}
</style>
