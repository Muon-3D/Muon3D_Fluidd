<template>
  <main class="phone">
    <img
      class="phone-art"
      src="/vendor/muon3d-scenes/stills/iso-converge/signin-code-dark.webp"
      alt=""
    >
    <section class="phone-body">
      <h1 class="auth-h1">
        {{ heading }}
      </h1>
      <p
        v-if="error"
        role="alert"
      >
        This request is no longer available. Check your sign-in screen.
      </p>
      <p v-else-if="result === 'deny'">
        <a href="/signin?reset=1">Change your password</a> to keep your account safe.
      </p>
      <p v-else-if="result === 'approve'">
        Continue on the device where you started signing in.
      </p>
      <template v-else-if="request">
        <p>Someone is signing in to <b>{{ request.client }}</b> as {{ request.email }}.</p>
        <fieldset>
          <legend>Tap the number shown on the sign-in screen</legend>
          <div class="numbers">
            <button
              v-for="number in request.choices"
              :key="number"
              type="button"
              :aria-pressed="selection === number ? 'true' : 'false'"
              :disabled="busy"
              @click="select(number)"
            >
              {{ number }}
            </button>
          </div>
        </fieldset>
        <dl>
          <div>
            <dt>Device</dt>
            <dd>{{ request.browser }}</dd>
          </div>
          <div>
            <dt>Place</dt>
            <dd>{{ request.place }} (approximate)</dd>
          </div>
          <div>
            <dt>Time</dt>
            <dd>{{ timeOfDay(request.sent_at * 1000) }}</dd>
          </div>
        </dl>
        <button
          class="approve"
          type="button"
          :disabled="busy || !matches"
          @click="decide('approve')"
        >
          Approve
        </button>
        <button
          class="deny"
          type="button"
          :disabled="busy"
          @click="decide('deny')"
        >
          Deny
        </button>
        <p class="auth-small">
          Not you? Tap Deny and we will ask you to change your password.
        </p>
      </template>
      <p
        v-else
        role="status"
      >
        Checking for a request…
      </p>
    </section>
  </main>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { apiFetch } from '../../services/api'
import { timeOfDay } from '../../services/app-approval'

interface RequestDetails {
  id: string
  choices: string[]
  email: string
  client: string
  browser: string
  place: string
  sent_at: number
  expires_at: number
}

function currentRequest (value: RequestDetails) {
  const choices = value?.choices
  return Array.isArray(choices) && choices.length === 3 && new Set(choices).size === 3 &&
    choices.every(n => typeof n === 'string' && /^\d{2}$/.test(n)) &&
    [value.id, value.email, value.client, value.browser, value.place].every(s => typeof s === 'string' && s) &&
    Number.isSafeInteger(value.sent_at) && Number.isSafeInteger(value.expires_at) &&
    value.expires_at > value.sent_at && value.expires_at * 1000 > Date.now()
}

export default defineComponent({
  name: 'PhoneApproval',
  setup () {
    const request = ref<RequestDetails>()
    const busy = ref(false)
    const error = ref(false)
    const selection = ref('')
    const matches = ref(false)
    const result = ref<'approve' | 'deny'>()
    const heading = computed(() => {
      if (error.value) return 'Check your sign-in'
      if (!result.value) return 'Approve this sign-in?'
      return result.value === 'approve' ? 'Sign-in approved' : 'Sign-in denied'
    })
    const controller = new AbortController()
    const { signal } = controller
    let expiry: number
    let check = 0

    watch(heading, value => { document.title = value + ' · MUON3D' }, { immediate: true })

    function stop () {
      window.clearTimeout(expiry)
      request.value = undefined
      controller.abort()
    }

    function expire () {
      if (!signal.aborted) error.value = true
      stop()
    }

    onMounted(async () => {
      window.addEventListener('pagehide', expire)
      try {
        const data = await apiFetch<RequestDetails>('/__approval/request', { signal })
        if (signal.aborted) return
        if (!currentRequest(data)) return expire()
        request.value = data
        expiry = window.setTimeout(expire, data.expires_at * 1000 - Date.now())
      } catch { expire() }
    })

    onBeforeUnmount(() => {
      window.removeEventListener('pagehide', expire)
      stop()
    })

    async function select (number: string) {
      if (!request.value || busy.value) return
      const sequence = ++check
      matches.value = false
      selection.value = number
      try {
        const response = await apiFetch<{ matches: boolean }>('/__approval/match', {
          method: 'POST', body: { id: request.value.id, number }, signal
        })
        if (!signal.aborted && sequence === check) matches.value = response.matches === true
      } catch {
        if (sequence === check) expire()
      }
    }

    async function decide (decision: 'approve' | 'deny') {
      if (!request.value || busy.value || (decision === 'approve' && !matches.value)) return
      if (!currentRequest(request.value)) return expire()
      busy.value = true
      ++check
      try {
        const response = await apiFetch<{ ok: boolean }>('/__approval/decision', {
          method: 'POST',
          body: { id: request.value.id, decision, number: decision === 'approve' ? selection.value : undefined },
          signal
        })
        if (signal.aborted) return
        if (response.ok !== true) return expire()
        result.value = decision
        stop()
      } catch { expire() }
    }

    return { heading, request, timeOfDay, select, selection, matches, busy, decide, error, result }
  }
})
</script>

<style scoped>
.phone {
  min-height: 100dvh;
  background: #141414;
  color: #f4f4f5;
  color-scheme: dark;
}

.phone-art {
  display: block;
  width: 100%;
  height: 150px;
  object-fit: cover;
}

.phone-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 390px;
  margin: auto;
  padding: 24px 20px 32px;
  overflow-wrap: anywhere;
}

.phone-body h1 {
  color: inherit;
  font-size: 24px;
  line-height: 30px;
}

.phone-body p,
.phone-body dl,
.phone-body fieldset,
.phone-body dd {
  margin: 0;
}

.phone-body p {
  color: #c6cfce;
  font-size: 14px;
  line-height: 19px;
}

.phone-body p.auth-small {
  font-size: 13px;
  line-height: 17px;
}

.phone-body a {
  color: #80d6d1;
}

.phone-body fieldset {
  border: none;
  padding: 0;
  min-width: 0;
}

.phone-body legend {
  margin-bottom: 8px;
  padding: 0;
  font: 600 13px / 18px var(--m3d-font-sans);
}

.numbers {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.phone-body button {
  height: 50px;
  border: 0;
  border-radius: 99px;
  font: 600 15px var(--m3d-font-sans);
  cursor: pointer;
}

.numbers button {
  height: 64px;
  background: #242424;
  color: inherit;
  border: 1.5px solid #484848;
  border-radius: 22px;
  font: 600 28px / 1 var(--m3d-font-mono);
}

.numbers [aria-pressed="true"] {
  background: #2d3939;
  border-color: #80d6d1;
  box-shadow: 0 0 0 3px rgb(128 214 209 / 25%);
}

.phone-body :focus-visible {
  outline: 3px solid #80d6d1;
  outline-offset: 3px;
}

.phone-body dl {
  padding: 6px 16px;
  background: #242424;
  border-radius: 22px;
  font-size: 14px;
}

.phone-body dl div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 0;
}

.phone-body dl div + div {
  border-top: 1px solid #3b3b3b;
}

.phone-body dd {
  color: #c6cfce;
  text-align: right;
}

.approve {
  background: #80d6d1;
  color: #000;
}

.deny {
  background: rgb(255 69 58 / 16%);
  color: #ff8f89;
}

.phone-body button:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
