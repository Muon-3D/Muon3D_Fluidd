<template>
  <AuthLayout
    v-slot="{ fadeOutAndGo }"
    :step="step"
  >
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
          <AuthField
            id="probe-email"
            v-model="email"
            label="Probe email"
            type="email"
            autocomplete="off"
          />
          <AuthButton type="submit">
            <template #icon>
              <svg
                viewBox="0 0 24 24"
                fill="currentColor"
              ><path :d="mdiArrowRight" /></svg>
            </template>
            Continue
          </AuthButton>
        </form>
        <div
          v-else
          class="layout-probe layout-probe--second"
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
            @click="fadeOutAndGo('#handoff')"
          >
            Finish probe
          </button>
        </div>
      </template>
    </AuthScreens>
    <div
      v-if="step === 'choose'"
      class="layout-probe-controls"
    >
      <AuthField
        id="probe-sample-password"
        v-model="samplePassword"
        label="Sample password"
        type="password"
        autocomplete="off"
        error="Enter your password."
        hint="Use the password for this account."
      />
      <CodeBoxes />
      <div class="auth-row probe-button-row">
        <AuthButton variant="secondary">
          <template #icon>
            <svg
              viewBox="0 0 24 24"
              fill="currentColor"
            ><path :d="mdiRefresh" /></svg>
          </template>
          Try again
        </AuthButton>
        <AuthButton
          loading
          @click="unexpectedClick = true"
        >
          Checking
        </AuthButton>
      </div>
      <Countdown
        id="probe-countdown"
        class="auth-text"
        :retry-after-s="125"
      />
      <AuthButton
        variant="secondary"
        disabled
        aria-describedby="probe-countdown"
      >
        Resend code
      </AuthButton>
      <p v-if="unexpectedClick">
        Unexpected click
      </p>
      <InlineAlert
        variant="danger"
        code="sign_in_failed"
        request-id="sample-request"
      >
        We could not sign you in.
      </InlineAlert>
      <InlineAlert>Check your email for the code.</InlineAlert>
    </div>
  </AuthLayout>
</template>

<script lang="ts">
import { mdiArrowRight, mdiRefresh } from '@mdi/js'
import { defineComponent } from 'vue'
import AuthButton from '../../components/AuthButton.vue'
import AuthField from '../../components/AuthField.vue'
import CodeBoxes from '../../components/CodeBoxes.vue'
import Countdown from '../../components/Countdown.vue'
import InlineAlert from '../../components/InlineAlert.vue'
import AuthLayout from '../../components/AuthLayout.vue'
import AuthScreens from '../../components/AuthScreens.vue'
import type { ArtStep } from '../../components/ArtPanel.vue'

export default defineComponent({
  name: 'LayoutProbe',
  components: { AuthButton, AuthField, AuthLayout, AuthScreens, CodeBoxes, Countdown, InlineAlert },
  data () {
    return {
      step: 'choose' as ArtStep,
      email: '',
      samplePassword: '',
      unexpectedClick: false,
      mdiArrowRight,
      mdiRefresh
    }
  },
  mounted () {
    document.title = 'Layout probe · MUON3D'
  }
})
</script>

<style lang="scss" scoped>
.layout-probe,
.layout-probe-controls {
  display: flex;
  flex-direction: column;
  gap: var(--auth-gap, 16px);
}

.probe-button-row {
  gap: 8px;
}

.layout-probe--second {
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
