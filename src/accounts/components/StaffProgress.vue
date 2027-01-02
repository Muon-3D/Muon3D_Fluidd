<template>
  <div class="staff-progress">
    <p
      v-if="sentence"
      class="auth-text"
    >
      {{ sentence }}
    </p>
    <AccountChip
      v-if="context"
      :email="context.account.email"
      :name="context.account.initial || context.account.display_name"
      masked
    />
    <ol
      v-if="mode !== 'staff-only' || context"
      class="staff-steps"
      aria-label="Staff sign-in"
    >
      <li :aria-current="context ? undefined : 'step'">
        <i aria-hidden="true">{{ context ? '✓' : '1' }}</i>
        <b>{{ context ? 'Signed in as ' + (context.account.display_name || context.account.email) : 'Signed in with MUON3D' }}</b>
        <span>{{ context ? signedIn : 'needed now' }}</span>
      </li>
      <li
        v-if="mode === 'staff-only'"
        class="ended"
      >
        <i aria-hidden="true">✕</i>
        <b>A Muon3D staff account</b>
        <span>not on this account</span>
      </li>
      <template v-else>
        <li :aria-current="context && mode !== 'fresh' ? 'step' : undefined">
          <i aria-hidden="true">{{ mode === 'fresh' ? '✓' : '2' }}</i>
          <b>Passkey in the last 5 minutes</b>
          <span role="status">{{ passkey }}</span>
        </li>
        <li :class="mode === 'ended' ? 'ended' : 'pending'">
          <i aria-hidden="true">{{ mode === 'ended' ? '✕' : '3' }}</i>
          <b>Live staff session</b>
          <span>{{ session }}</span>
        </li>
      </template>
    </ol>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, onMounted, ref, type PropType } from 'vue'
import { type ConfirmContext } from '../services/confirm'
import { providerNames } from '../services/providers'
import AccountChip from './AccountChip.vue'
import { PRODUCT_FULL } from '@/services/suite/product-name'

const methods = new Map(Object.entries({
  ...providerNames,
  password: 'a password',
  passkey: 'a passkey',
  link: 'an email link'
}))

// Elapsed times are display only. The server supplies the sign-in state.
function elapsed (at: string | null | undefined, now: number, long = false): string {
  if (!at) return ''
  const minutes = Math.floor((now - Date.parse(at)) / 60000)
  if (!Number.isFinite(minutes) || minutes < 0) return ''
  if (!minutes) return 'just now'
  const count = minutes < 60 ? minutes : minutes < 1440 ? Math.floor(minutes / 60) : Math.floor(minutes / 1440)
  const unit = minutes < 60 ? 'minute' : minutes < 1440 ? 'hour' : 'day'
  if (!long && unit !== 'day') return `${count} ${unit === 'minute' ? 'min' : 'h'} ago`
  return `${count} ${unit}${count === 1 ? '' : 's'} ago`
}

export default defineComponent({
  name: 'StaffProgress',
  components: { AccountChip },
  props: {
    app: { type: String, default: '' },
    mode: { type: String, required: true },
    context: { type: Object as PropType<ConfirmContext>, default: undefined },
    ended: { type: String, default: '' },
    busy: Boolean
  },
  setup (props) {
    const now = ref(Date.now())
    let clock: number
    onMounted(() => { clock = window.setInterval(() => { now.value = Date.now() }, 60_000) })
    onBeforeUnmount(() => window.clearInterval(clock))

    const sentence = computed(() => {
      if (props.mode === 'staff-only') {
        const name = props.context?.account.display_name || props.context?.account.email
        const intro = name ? `You're signed in as ${name}, which isn't a Muon3D staff account. ` : ''
        return intro + `Your own printers, files and sharing are all in ${PRODUCT_FULL}.`
      }
      if (props.mode === 'ended') return 'Confirm with your passkey to continue.'
      if (props.mode === 'fresh') return ''
      const age = elapsed(props.context?.last_passkey_at, now.value, true)
      const intro = props.mode === 'stale' ? 'Your last passkey sign-in was too long ago. ' : ''
      return intro + (age
        ? `${props.app} needs a passkey sign-in from the last 5 minutes. Your last one was ${age}.`
        : `${props.app} opens only after a passkey sign-in from the last 5 minutes. Nothing of ${props.app} has loaded yet.`)
    })
    const signedIn = computed(() => {
      if (props.mode === 'ended') return 'still signed in'
      const signIn = props.context?.signed_in
      const method = signIn && methods.get(signIn.method)
      const age = props.mode === 'staff-only' ? '' : elapsed(signIn?.at, now.value)
      return [method && 'with ' + method, age].filter(Boolean).join(' · ') || 'signed in'
    })
    const passkey = computed(() => {
      if (props.mode === 'fresh') return ['confirmed', elapsed(props.context?.last_passkey_at, now.value)].filter(Boolean).join(' · ')
      if (props.busy) return 'waiting for the tap'
      return props.context ? 'needed now' : 'next'
    })
    const session = computed(() => {
      if (props.mode !== 'ended') return 'not confirmed'
      if (props.ended === 'limit') return 'ended · 60 min limit'
      if (props.ended === 'idle') return 'ended · 15 min idle'
      return 'ended'
    })
    return { sentence, signedIn, passkey, session }
  }
})
</script>

<style scoped lang="scss">
.staff-progress,
.staff-steps {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.staff-progress {
  overflow-wrap: anywhere;
}

.staff-steps {
  gap: 9px;
  padding: 12px 14px;
  margin: 0;
  list-style: none;
  font: 400 13px / 19px var(--m3d-font-sans);

  li {
    display: grid;
    align-items: center;
    grid-template-columns: 18px minmax(0, 1fr) fit-content(45%);
    gap: 10px;
    overflow-wrap: anywhere;
  }

  b {
    font-weight: 400;
  }

  span {
    color: var(--m3d-text-muted);
    text-align: right;
    font-size: 12px;
    line-height: 16px;
  }

  i {
    display: grid;
    place-items: center;
    box-sizing: border-box;
    height: 18px;
    border-radius: 50%;
    font: 600 10px / 1 var(--m3d-font-sans);
    color: var(--m3d-accent-text);
    background: var(--m3d-accent-soft);
  }

  .ended i {
    color: var(--m3d-danger);
    background: color-mix(in srgb, var(--m3d-danger) 12%, transparent);
  }

  [aria-current] i {
    border: 1.5px solid currentColor;
    background: transparent;
  }

  .pending i,
  [aria-current] ~ li:not(.ended) i {
    color: var(--m3d-text-muted);
    background: transparent;
  }
}

@media (width < 480px) {
  .staff-steps {
    padding-inline: 0;
  }
}
</style>
