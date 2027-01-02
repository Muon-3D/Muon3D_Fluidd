<template>
  <v-footer
    app
    absolute
    inset
    color="transparent"
    class="footer justify-end"
  >
    <span class="secondary--text">
      {{ product }} v{{ version }}-{{ hash }} &middot;
      <!-- The GPL notice for Fluidd, which Control is based on, lives on this page. -->
      <a
        :href="licencesUrl"
        target="_blank"
        rel="noopener"
        class="secondary--text"
      >Licences</a>
    </span>
  </v-footer>
</template>

<script lang="ts">
import Vue from 'vue'
import { Component } from 'vue-property-decorator'
import { PRODUCT_FULL } from '@/services/suite/product-name'

@Component({})
export default class AppFooter extends Vue {
  readonly product = PRODUCT_FULL

  get version () {
    return import.meta.env.VERSION
  }

  get licencesUrl () {
    return `${import.meta.env.BASE_URL}licences.html`
  }

  get hash () {
    return import.meta.env.HASH
  }
}
</script>

<style lang="scss" scoped>
  .footer {
    span {
      flex: 0 0 auto;
      font-size: 0.75rem;
    }
  }
</style>
