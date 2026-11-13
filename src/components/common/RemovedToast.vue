<template>
  <m3-toast
    :value="state.open"
    position="bottom"
    :timeout="6000"
    :stamp="state.removed && state.removed.name"
    data-tid="removed-toast"
    @input="onInput"
  >
    Removed {{ state.removed ? state.removed.name : '' }} ·
    <template #action>
      <button
        type="button"
        class="cbtn cbtn--primary"
        data-tid="removed-undo"
        @click="undo"
      >
        Undo
      </button>
    </template>
  </m3-toast>
</template>

<script lang="ts">
import Vue from 'vue'
import { Component } from 'vue-property-decorator'
import M3Toast from '@/components/ui/M3Toast.vue'
import { forgetRemoved, removedState, takeRemoved } from '@/services/printers-page/removed'

/** "Removed {name} · Undo", wherever Remove was used: the Printers page or the header switcher. */
@Component({ components: { M3Toast } })
export default class RemovedToast extends Vue {
  state = removedState

  onInput (open: boolean) {
    if (!open) forgetRemoved()
  }

  undo () {
    for (const x of takeRemoved()) this.$store.dispatch('config/restoreInstance', x)
  }
}
</script>
