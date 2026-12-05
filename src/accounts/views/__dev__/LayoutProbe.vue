<template>
  <AuthLayout :step="step">
    <AuthScreens
      initial-screen="choose"
      @screen-change="step = $event"
    >
      <template #default="{ screen, show }">
        <form
          v-if="screen === 'choose'"
          class="layout-probe"
          @submit.prevent="show('password')"
        >
          <h1
            class="auth-h1"
            tabindex="-1"
          >
            Layout probe
          </h1>
          <label class="layout-probe__field">
            Probe email
            <input
              v-model="email"
              type="email"
              autocomplete="off"
            >
          </label>
          <button type="submit">
            Continue
          </button>
        </form>
        <div
          v-else
          class="layout-probe"
        >
          <p
            class="auth-step-label"
            aria-label="Step 2 of 2: Password"
          >
            Layer 02 / 02 · Password
          </p>
          <h1
            class="auth-h1"
            tabindex="-1"
          >
            Second screen
          </h1>
          <label class="layout-probe__field">
            Probe password
            <input autocomplete="off">
          </label>
          <button
            type="button"
            @click="show('choose', 'back')"
          >
            Change
          </button>
          <button
            type="button"
            @click="finish"
          >
            Finish probe
          </button>
        </div>
      </template>
    </AuthScreens>
  </AuthLayout>
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import AuthLayout from '../../components/AuthLayout.vue'
import AuthScreens, { fadeOutAndGo } from '../../components/AuthScreens.vue'
import type { ArtStep } from '../../components/ArtPanel.vue'

export default defineComponent({
  name: 'LayoutProbe',
  components: { AuthLayout, AuthScreens },
  data () {
    return {
      step: 'choose' as ArtStep,
      email: ''
    }
  },
  mounted () {
    document.title = 'Layout probe · MUON3D'
  },
  methods: {
    finish () {
      return fadeOutAndGo('#handoff')
    }
  }
})
</script>

<style lang="scss" scoped>
.layout-probe {
  display: flex;
  flex-direction: column;
  gap: var(--auth-gap, 16px);

  input,
  button {
    box-sizing: border-box;
    min-height: 48px;
    color: var(--m3d-text);
    background: var(--m3d-fill);
    border: 0;
    font: inherit;

    &:focus-visible {
      outline: 3px solid var(--m3d-focus-ring);
      outline-offset: 2px;
    }
  }

  input {
    padding: 0 14px;
    border-radius: var(--m3d-radius-sm);
  }

  button {
    padding: 0 18px;
    border-radius: var(--m3d-radius-pill);
    cursor: pointer;

    &:hover {
      background: var(--m3d-fill-strong);
    }
  }
}

.layout-probe__field {
  display: flex;
  flex-direction: column;
  gap: var(--auth-field-gap, 8px);
  color: var(--m3d-text-muted);
  font-size: 13px;
  font-weight: 600;
}
</style>
