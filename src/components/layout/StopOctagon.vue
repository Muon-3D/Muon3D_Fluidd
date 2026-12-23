<template>
  <!-- The emergency stop's mark: a red octagon with a white bar. The same paths as the phone app's. -->
  <svg
    class="stop-octagon"
    width="28"
    height="28"
    viewBox="0 0 24 24"
    aria-hidden="true"
    focusable="false"
  >
    <path
      fill="var(--m3d-estop, #e0241f)"
      d="M7.9 2h8.2L22 7.9v8.2L16.1 22H7.9L2 16.1V7.9z"
    />
    <path
      fill="#fff"
      d="M6 10.5h12v3H6z"
    />
  </svg>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'

@Component({})
export default class StopOctagon extends Vue {}
</script>
