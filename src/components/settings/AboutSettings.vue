<template>
  <section
    id="about"
    class="stile"
    aria-labelledby="about-heading"
  >
    <header class="stile__head">
      <h2 id="about-heading">
        About
      </h2>
    </header>

    <div class="slist">
      <div class="srow">
        <span class="srow__text">Version</span>
        <span
          class="srow__v"
          data-tid="about-version"
          :data-build-commit="buildCommit"
        >{{ controlVersion }}</span>
      </div>
      <div class="srow">
        <span class="srow__text">Open-source software</span>
        <a
          class="cbtn"
          :href="licencesUrl"
          target="_blank"
          rel="noopener"
        >Licences</a>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { Globals } from '@/globals'

const buildCommit = import.meta.env.BUILD_COMMIT ?? ''
const shortCommit = import.meta.env.HASH?.trim()
const controlVersion = `${Globals.PRODUCT_NAME} Control v${import.meta.env.VERSION}${shortCommit ? `-${shortCommit}` : ''}`
const licencesUrl = `${import.meta.env.BASE_URL}licences.html`
</script>
