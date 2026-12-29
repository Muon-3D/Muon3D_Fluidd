<template>
  <site-header :options="options">
    <slot />
  </site-header>
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import SiteHeader from '@/components/layout/SiteHeader.vue'
import type { HeaderOptions } from '@/services/suite/header'

// Public documents and missing pages never start a session lookup or automatic sign-in.
export default defineComponent({
  name: 'PublicAccountHeader',
  components: { SiteHeader },
  computed: {
    options (): HeaderOptions {
      return { product: 'account', person: null, signIn: () => this.$router.push('/signin') }
    }
  }
})
</script>
