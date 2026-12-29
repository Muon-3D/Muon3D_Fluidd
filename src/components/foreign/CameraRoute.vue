<template>
  <component
    :is="isForeign ? 'foreign-camera' : 'camera'"
    v-bind="$attrs"
    :key="isForeign ? $route.params.printer : undefined"
  />
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import { isForeignSlug } from '@/services/printer-pages'

@Component({
  inheritAttrs: false,
  components: {
    Camera: () => import('@/views/Camera.vue'),
    ForeignCamera: () => import('./ForeignPrinterCamera.vue')
  }
})
export default class CameraRoute extends Vue {
  get isForeign () { return isForeignSlug(this.$route.params.printer) }
}
</script>
