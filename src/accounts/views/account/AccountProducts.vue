<template>
  <div
    ref="root"
    class="products"
    @focusout="leave"
  >
    <button
      ref="trigger"
      type="button"
      class="products__trigger"
      aria-haspopup="menu"
      aria-label="Muon3D Account, switch product"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="open ? 'suite-products' : undefined"
      data-tid="suite-selector"
      @click="open ? close() : show(0)"
      @keydown.down.prevent="show(0)"
      @keydown.up.prevent="show(-1)"
    >
      MUON3D
      <span class="products__name">Account</span>
      <AIcon
        name="chevron-down"
        :size="16"
      />
    </button>
    <div
      v-if="open"
      id="suite-products"
      class="products__menu"
      role="menu"
      aria-label="Muon3D products"
      data-tid="suite-menu"
      @keydown="move"
    >
      <a
        v-for="item in products"
        :key="item.id"
        :href="item.address || undefined"
        class="products__row"
        role="menuitem"
        tabindex="-1"
        :data-tid="'suite-item-' + item.id"
        @click="close"
      >
        <span class="products__tile">
          <svg
            aria-hidden="true"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linejoin="round"
            stroke-linecap="round"
          >
            <path :d="item.icon" />
          </svg>
        </span>
        <span>
          <strong>{{ item.name }}</strong>
          <small>{{ item.description }}</small>
        </span>
        <AIcon
          name="external-link"
          :size="14"
        />
      </a>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { staffMenuItems, staffRole } from '@/services/admin/membership'
import list from '@/services/suite/muon-products.json'
import AIcon from '../../ui/AIcon.vue'

export default defineComponent({
  name: 'AccountProducts',
  components: { AIcon },
  props: { role: { type: String, default: '' } },
  setup (props) {
    const root = ref<HTMLElement>()
    const trigger = ref<HTMLButtonElement>()
    const open = ref(false)
    const products = computed(() => {
      const visible = new Set<string>(['control', 'library', 'slicer', 'design', 'store', ...staffMenuItems(staffRole({ staff_role: props.role }))])
      return list.products.filter(p => p.address && visible.has(p.id))
    })
    function close () {
      open.value = false
      trigger.value?.focus()
    }
    function show (index: number) {
      open.value = true
      nextTick(() => {
        const links = root.value?.querySelectorAll('a')
        if (links?.length) links[(index + links.length) % links.length].focus()
      })
    }
    function move (event: KeyboardEvent) {
      const index = Array.from(root.value!.querySelectorAll('a')).findIndex(link => link === document.activeElement)
      if (event.key === 'ArrowDown') show(index + 1)
      else if (event.key === 'ArrowUp') show(index - 1)
      else if (event.key === 'Home') show(0)
      else if (event.key === 'End') show(-1)
      else if (event.key === 'Escape') close()
      else return
      event.preventDefault()
    }
    function leave (event: FocusEvent) {
      if (!root.value?.contains(event.relatedTarget as Node | null)) open.value = false
    }
    function outside (event: Event) {
      if (!root.value?.contains(event.target as Node)) open.value = false
    }
    onMounted(() => document.addEventListener('pointerdown', outside))
    onBeforeUnmount(() => document.removeEventListener('pointerdown', outside))
    return { root, trigger, products, open, close, show, move, leave }
  }
})
</script>

<style scoped>
.products { position: relative; }
.products__trigger {
  display: flex;
  align-items: center;
  padding: 12px 10px;
  margin-left: -10px;
  gap: 10px;
  border-radius: var(--m3d-radius-md);
  font: 400 clamp(12px, 3.4vw, 18px) / 1 var(--m3d-font-display);
  text-transform: uppercase;
  color: var(--m3d-text);
  border: 0;
  background: transparent;
  cursor: pointer;
}
.products__name { padding-left: 10px; border-left: 1px solid var(--m3d-border-strong); }
.products__trigger[aria-expanded="true"] .a-icon { transform: rotate(180deg); }
.products__menu {
  position: absolute;
  top: calc(100% + 4px);
  left: -8px;
  width: min(340px, calc(100vw - 24px));
  max-height: calc(100dvh - 80px);
  overflow: auto;
  box-sizing: border-box;
  padding: 8px;
  border-radius: var(--m3d-radius-float);
  box-shadow: var(--m3d-glass-edge), var(--m3d-shadow-float);
  background: var(--m3d-raised);
}
.products__row {
  display: grid;
  grid-template-columns: 38px 1fr auto;
  align-items: center;
  gap: 12px;
  padding: 9px 12px;
  border-radius: var(--m3d-radius-md);
  color: var(--m3d-text);
  text-decoration: none;
  line-height: 1.4;
}
.products__row strong { font-size: 14px; }
.products__row small { display: block; font-size: 13px; color: var(--m3d-text-muted); }
.products__tile {
  display: grid;
  place-items: center;
  border-radius: 11px;
  width: 38px;
  height: 38px;
  background: var(--m3d-fill);
  overflow: hidden;
}
.products__row:hover, .products__trigger:hover, .products__trigger[aria-expanded="true"] { background: var(--m3d-fill); }
.products :focus-visible { outline: 3px solid var(--m3d-focus-ring); outline-offset: 1px; }
@media (max-width: 440px) {
  .products__trigger { gap: 6px; }
  .products__name { padding-left: 6px; }
}
</style>
