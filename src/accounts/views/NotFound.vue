<template>
  <div>
    <public-account-header />
    <main class="not-found">
      <div class="not-found__col">
        <h1
          class="auth-h1"
          tabindex="-1"
        >
          Page not found
        </h1>
        <router-link
          to="/signin"
          class="auth-link"
        >
          Go to sign-in
        </router-link>
        <a
          class="auth-link"
          :href="homeUrl"
        >Muon3D home</a>
      </div>
    </main>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import PublicAccountHeader from '../components/PublicAccountHeader.vue'
import { HOME_URL } from '../services/links'

export default defineComponent({
  name: 'NotFound',
  components: { PublicAccountHeader },
  data () {
    return { homeUrl: HOME_URL }
  },
  mounted () {
    document.title = 'Page not found · MUON3D'
  }
})
</script>

<style lang="scss" scoped>
.not-found {
  min-height: calc(100dvh - var(--mh-height));
  padding: 64px 20px 32px;
  box-sizing: border-box;
}

.not-found__col {
  width: 420px;
  max-width: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.auth-h1 {
  font-family: var(--m3d-font-display);
  font-size: 26px;
  line-height: 32px;
  font-weight: 400;
  letter-spacing: -0.005em;
  color: var(--m3d-text);
  margin: 0;
}

.auth-link {
  color: var(--m3d-accent-text);
  font-weight: 500;
  text-decoration: none;
  align-self: flex-start;

  &:hover,
  &:focus-visible {
    text-decoration: underline;
  }
}
</style>
