<template>
  <!--
    The emergency stop's mark, the only drawing of it: the top bar's button and, through FrameIcon "estop", every menu
    entry. The same paths as the phone app's. To change the glyph, change the second path.
  -->
  <svg
    class="stop-octagon"
    width="28"
    height="28"
    viewBox="0 0 24 24"
    aria-hidden="true"
    focusable="false"
  >
    <path
      class="stop-octagon__shape"
      d="M7.9 2h8.2L22 7.9v8.2L16.1 22H7.9L2 16.1V7.9z"
    />
    <path
      class="stop-octagon__glyph"
      d="M10.6 5.6h2.8v8.4h-2.8zM12 15.2a1.6 1.6 0 1 0 0 3.2a1.6 1.6 0 1 0 0-3.2z"
    />
  </svg>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'

@Component({})
export default class StopOctagon extends Vue {}
</script>

<style lang="scss">
  .stop-octagon__shape { fill: var(--stop-octagon-fill, var(--m3d-estop, #e0241f)); stroke: none; }
  .stop-octagon__glyph { fill: var(--stop-octagon-glyph, #fff); stroke: none; }

  // On a red menu entry it is the other way round, or the octagon would not show.
  .stop-menu__stop,
  .home-card-menu__item--estop,
  .menu-estop,
  .acct-menu__stop {
    --stop-octagon-fill: #fff;
    --stop-octagon-glyph: var(--m3d-estop, #e0241f);
  }
</style>
