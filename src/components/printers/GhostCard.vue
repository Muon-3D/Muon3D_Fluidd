<template>
  <aside
    class="ghost-card"
    data-tid="ghost-card"
  >
    <frame-icon name="cloud" />
    <p>Printers on other networks appear when you sign in</p>
    <a
      href="/account"
      data-tid="sign-in"
      @click.prevent="$emit('sign-in')"
    >Sign in</a>
  </aside>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'

@Component({ components: { FrameIcon } })
export default class GhostCard extends Vue {}
</script>

<style lang="scss" scoped>
  .ghost-card {
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 8px;
    min-height: 230px;
    padding: 16px;
    border: 1px dashed var(--m3d-border-strong);
    border-radius: var(--m3d-radius-md);
    color: var(--m3d-text-muted);
    font-size: 13px;
    text-align: center;

    svg { width: 40px; height: 40px; }
    p { max-width: 200px; margin: 0; }
    a { color: var(--m3d-accent); font-weight: 600; }
  }
</style>
