<template>
  <main class="not-found">
    <div class="not-found__col">
      <div
        class="not-found__wordmark"
        aria-hidden="false"
      >
        MUON3D
      </div>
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
    </div>
  </main>
</template>

<script lang="ts">
import { defineComponent } from 'vue'

export default defineComponent({
  name: 'NotFound',
  mounted () {
    document.title = 'Page not found · MUON3D'
  }
})
</script>

<style lang="scss" scoped>
.not-found {
  min-height: 100dvh;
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

.not-found__wordmark {
  font-family: var(--m3d-font-display);
  font-size: 18px;
  line-height: 20px;
  letter-spacing: 0;
  color: var(--m3d-text);
  margin-bottom: 32px;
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
