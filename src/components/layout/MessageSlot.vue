<template>
  <div class="message-slot">
    <div
      ref="item"
      class="message-slot"
    >
      <slot />
    </div>
  </div>
</template>

<script lang="ts">
import Vue from 'vue'

/** For messages owned by a menu or a page. Keep Vue's root in place and
 * move only the stable slot container, including its original live region. */
export default Vue.extend({
  mounted () {
    document.querySelector('.message-stack__more')?.appendChild(this.$refs.item as HTMLElement)
  },
  beforeDestroy () {
    (this.$refs.item as HTMLElement).remove()
  }
})
</script>

<style scoped>
.message-slot { display: contents; }
</style>
