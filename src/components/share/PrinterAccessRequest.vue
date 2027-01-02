<template>
  <div class="access-request">
    <p
      role="status"
      data-tid="access-status"
    >
      {{ message }}
    </p>
    <p
      v-if="request?.error"
      role="alert"
    >
      {{ request.error }}
    </p>
    <a
      v-if="controlLink"
      class="access-request__button"
      :href="controlLink"
      target="_blank"
      rel="noopener noreferrer"
      data-tid="request-in-control"
    >Request access in {{ product }}</a>
    <button
      v-else-if="printerId && state !== 'allowed' && state !== 'refused'"
      type="button"
      class="access-request__button"
      :disabled="request?.busy"
      :data-tid="state === 'pending' ? 'check-access' : 'request-access'"
      @click="submit"
    >
      {{ state === 'pending' ? 'Check now' : 'Request access' }}
    </button>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { isPrinterSecureOrigin } from '@/services/secure-origin'
import { NO_ACCESS } from '@/services/managed-transport/refusal'
import type { JoinApproval } from '@/services/account/api'
import { onAccountCleared } from '@/services/muon-cloud/account-events'
import { cloudSessionAllowed, controlUrl } from '@/services/muon-cloud/api'
import { cloudState, refreshPrinters } from '@/services/muon-cloud/state'
import { PRODUCT_FULL } from '@/services/suite/product-name'

interface AccessRequest {
  id: string;
  state: 'idle' | JoinApproval['state'];
  busy: boolean;
  error: string;
}

// Keep the same approval across Grid, List and the switcher. The requester's
// approval deliberately has no printer id. Never infer one from a name or URL.
const requests = Vue.observable({ byPrinter: {} as Record<string, AccessRequest> })
onAccountCleared(() => { requests.byPrinter = {} })

const messages = {
  idle: NO_ACCESS,
  pending: "We've asked the owner. They have a day to answer.",
  allowed: 'The owner gave you viewer access. You can open this printer now.',
  refused: 'The owner declined your request.',
  expired: 'Your request expired. You can ask again.'
}

/**
 * Why Muon3D refused the request with a 403. The console names its failures with stable codes, but only in its logs and
 * metrics: the body is `{ error: <sentence> }`, so no code reaches the browser today. A `code` field is read if the
 * console ever sends one (`console.auth.email_unverified`); until then the two known sentences are the only match, and
 * any other 403 gets the neutral message rather than a guess about the person's email.
 */
const EMAIL_UNVERIFIED = 'console.auth.email_unverified'

function forbiddenReason (e: { message?: string, body?: Record<string, unknown> }): string | null {
  const code = e.body?.code ?? e.body?.error_code
  const said = `${typeof e.body?.error === 'string' ? e.body.error : ''} ${e.message ?? ''}`.toLowerCase()
  if (code === EMAIL_UNVERIFIED || said.includes("confirm this account's address first")) {
    return 'Verify your email address before requesting access.'
  }
  if (said.includes('ask for access from the app or the browser')) {
    return `Sign in to ${PRODUCT_FULL} in a browser to request access.`
  }
  return null
}

function errorMessage (error: unknown, checking: boolean) {
  const e = error as { status?: number, message?: string, body?: Record<string, unknown> } | null
  if (e?.status === 401) return 'Sign in to Muon3D to request access.'
  if (e?.status === 429) return 'The daily request limit has been reached. Try again tomorrow.'
  const reason = e?.status === 403 ? forbiddenReason(e) : null
  if (reason) return reason
  return checking ? 'Could not check your request. Try again.' : 'Could not send your request. Try again.'
}

@Component({})
export default class PrinterAccessRequest extends Vue {
  readonly product = PRODUCT_FULL

  @Prop({ default: null }) readonly printerId!: string | null

  get request (): AccessRequest | undefined {
    return requests.byPrinter[`printer:${this.printerId}`]
  }

  get state () {
    return this.request?.state ?? 'idle'
  }

  /** HTTP cannot hold an account session. A secure printer's session is limited to local printer operations. */
  get controlLink () {
    return this.printerId && (!cloudSessionAllowed() || isPrinterSecureOrigin())
      ? controlUrl(`/?requestAccess=${encodeURIComponent(this.printerId)}`)
      : null
  }

  get message () {
    return this.printerId ? messages[this.state] : `${messages.idle}. Ask the owner to share it with you.`
  }

  async submit () {
    const printer = this.printerId
    if (!printer || this.controlLink || this.request?.busy) return
    const records = requests.byPrinter
    const request: AccessRequest = this.request ?? { id: '', state: 'idle', busy: false, error: '' }
    this.$set(records, `printer:${printer}`, request)
    if (!cloudState.account) {
      request.error = 'Sign in to Muon3D to request access.'
      this.$emit('sign-in')
      return
    }
    const checking = request.state === 'pending'
    request.busy = true
    request.error = ''
    try {
      const { accountApi } = await import('@/services/account/api')
      if (records !== requests.byPrinter) return
      if (checking) {
        const { approval } = await accountApi.approval(request.id)
        if (records !== requests.byPrinter) return
        request.state = approval.state
        if (approval.state === 'allowed') await refreshPrinters()
      } else {
        const answer = await accountApi.requestAccess(printer)
        request.id = answer.id
        request.state = 'pending'
      }
    } catch (error) {
      request.error = errorMessage(error, checking)
    } finally {
      request.busy = false
    }
  }
}
</script>

<style lang="scss" scoped>
  .access-request p { margin: 6px 0 10px; }

  .access-request__button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 40px;
    text-decoration: none;
    padding: 6px 16px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-accent);
    color: var(--m3d-bg);
    font-weight: 600;
  }

  .access-request__button:disabled { opacity: 0.6; }
</style>
