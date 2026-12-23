<template>
  <span ref="host">
    <div
      v-if="banner"
      ref="picture"
    >
      <slot name="banner" />
    </div>
    <!-- Not shown here: the menu shows it, unfolded under the row named by `panel-of`. -->
    <div
      v-if="panelOf"
      ref="panel"
    >
      <slot />
    </div>
  </span>
</template>

<script lang="ts">
import { defineComponent, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import { mountAccountMenu, type AccountItem, type AccountMenu, type AccountMenuOptions, type AccountPerson } from '@/services/suite/account-menu'

/** The account button and menu every Muon3D site shares (services/suite/account-menu.ts), in a Vue page. */
export default defineComponent({
  name: 'AccountMenuHost',
  props: {
    /** Null: signed out. */
    person: { type: Object as PropType<AccountPerson | null>, default: null },
    items: { type: Array as PropType<AccountItem[]>, default: () => [] },
    manage: { type: Object as PropType<AccountMenuOptions['manage']>, required: true },
    signOut: { type: Function as PropType<AccountMenuOptions['signOut']>, required: true },
    signIn: { type: Function as PropType<() => void>, default: undefined },
    opened: { type: Function as PropType<() => void>, default: undefined },
    /** What is in the slot `banner` goes across the top of the card. */
    banner: Boolean,
    /** The id of the item that unfolds what is in this component's slot. */
    panelOf: { type: String, default: '' }
  },
  setup (props, { expose }) {
    const host = ref<HTMLElement>()
    const panel = ref<HTMLElement>()
    const picture = ref<HTMLElement>()
    let menu: AccountMenu | null = null

    const options = (): AccountMenuOptions => ({
      person: props.person,
      items: props.items.map(item => item.id === props.panelOf ? { ...item, panel: panel.value } : item) as AccountMenuOptions['items'],
      manage: props.manage,
      banner: picture.value,
      signIn: props.signIn,
      signOut: () => props.signOut(),
      opened: () => props.opened?.()
    })

    onMounted(() => { menu = mountAccountMenu(host.value!, options()) })
    // What it shows, not the functions: a parent drawn again changes nothing here.
    watch(() => JSON.stringify([props.person, props.items, props.manage]), () => menu?.update(options()))
    onBeforeUnmount(() => menu?.destroy())

    const close = () => menu?.close()
    expose({ close })
    return { host, panel, picture, close }
  }
})
</script>
