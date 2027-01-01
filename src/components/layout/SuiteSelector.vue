<template>
  <div class="control-products">
    <div ref="start" />
    <div
      v-if="scan"
      class="control-scan"
      data-tid="suite-app-qr"
      aria-hidden="true"
    >
      <suite-qr-code
        :value="scan"
        :size="110"
      />
      Scan to get the Muon app
    </div>
  </div>
</template>

<script lang="ts">
import { closeBeforeQuestion } from '@/components/layout/question'
import { defineComponent, getCurrentInstance, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isNavigationFailure } from 'vue-router'
import { controlHomeV3 } from '@/services/flags'
import { cloudState } from '@/services/muon-cloud/state'
import { accountProducts } from '@/services/admin/membership'
import { leavingLoses } from '@/services/control/leaving-loses'
import { mountHeader, productsFor, type HeaderOptions } from '@/services/suite/header'
import { appLinkFor, CONTROL_ROUTES } from '@/services/suite/products'
import { productNote } from './product-note'

export default defineComponent({
  name: 'SuiteSelector',
  components: { SuiteQrCode: () => import('@/components/ui/AppQrCode.vue') },
  setup (_, { emit }) {
    const start = ref<HTMLElement>()
    const scan = ref('')
    const open = ref(false)
    const vm = getCurrentInstance()!.proxy
    let header: ReturnType<typeof mountHeader>
    const go = (path: string) => async () => {
      if (vm.$route.path === path) return
      try { await vm.$router.push(path) } catch (error) {
        if (!isNavigationFailure(error)) throw error
      }
    }
    const staff = () => accountProducts(cloudState.account)
    // Keep the printer and its stop in this tab even when nothing is running.
    const products = (): Partial<HeaderOptions> => {
      const printerServed = !controlHomeV3(vm.$store?.getters?.['config/getHostConfig'])
      return { staff: staff(), newTab: printerServed || undefined, productNote: productNote(printerServed) }
    }
    const keep = () => leavingLoses(vm.$store)
    onMounted(() => {
      const app = productsFor().find(p => p.id === 'app')
      const options: HeaderOptions = {
        product: 'control',
        ...products(),
        keep,
        routes: { control: go(CONTROL_ROUTES.control) },
        links: app?.address ? { app: appLinkFor(navigator.userAgent, app.address) } : undefined,
        scan: /android|iphone|ipad|ipod/i.test(navigator.userAgent) ? undefined : value => { scan.value = value },
        onProducts (shown) {
          open.value = shown
          if (!shown || !performance.mark) return
          performance.clearMeasures('e05:suite-menu-open')
          const startTime = performance.mark('e05:suite-menu-start').startTime
          requestAnimationFrame(() => {
            if (open.value) performance.measure('e05:suite-menu-open', { start: startTime })
          })
        }
      }
      header = mountHeader(start.value!, null, options)
      emit('ready', header.openProducts, start.value!.querySelector('button'))
    })
    watch(() => vm.$route.fullPath, () => header.close())
    watch([products, () => open.value && keep()], () => header.update(products()))
    onBeforeUnmount(closeBeforeQuestion(() => header?.close()))
    onBeforeUnmount(() => header?.destroy())
    return { start, scan }
  }
})
</script>

<style scoped>
.control-products { display: contents; }
.control-scan {
  position: absolute;
  top: 100%;
  left: 340px;
  width: 144px;
  padding: 12px;
  border-radius: 14px;
  background: var(--mh-card);
  box-shadow: var(--mh-shadow);
  text-align: center;
  font-size: 13px;
}
</style>
