import { computed, inject, provide, ref, type ComputedRef, type Ref } from 'vue'
import {
  accountsApi,
  isReauthRequired,
  isUnauthorized,
  redirectToSignIn,
  type AccountMe,
  type AccountPrinter,
  type ReauthBody
} from '../../services/account-api'

export interface ReauthPrompt {
  open: boolean
  needsCode: boolean
  hasPassword?: boolean
  hasPasskey?: boolean
  reason: string
  resolve?: (body: ReauthBody | null) => void
}

export interface AccountPageState {
  me: Ref<AccountMe | null>
  printers: Ref<AccountPrinter[]>
  printersLoaded: Ref<boolean>
  loading: Ref<boolean>
  online: Ref<boolean>
  writesDisabled: ComputedRef<boolean>
  deleting: ComputedRef<boolean>
  firstLoadError: Ref<unknown | null>
  reloadKey: Ref<number>
  reauth: Ref<ReauthPrompt>
  reportFirstLoadError: (err: unknown) => void
  retry: () => void
  refreshMe: () => Promise<void>
  refreshPrinters: () => Promise<void>
  withReauth: <T>(fn: (reauth: ReauthBody) => Promise<T>, reason?: string) => Promise<T | undefined>
  submitReauth: (body: ReauthBody) => void
  cancelReauth: () => void
}

export const ACCOUNT_PAGE_KEY = Symbol('AccountPageState')
const KEY = ACCOUNT_PAGE_KEY

export function provideAccountPage (): AccountPageState {
  const me = ref<AccountMe | null>(null)
  const printers = ref<AccountPrinter[]>([])
  const printersLoaded = ref(false)
  const loading = ref(true)
  const online = ref(typeof navigator === 'undefined' ? true : navigator.onLine !== false)
  const firstLoadError = ref<unknown | null>(null)
  const reloadKey = ref(0)
  const reauth = ref<ReauthPrompt>({ open: false, needsCode: false, reason: '' })

  const writesDisabled = computed(() => !online.value)
  const deleting = computed(() => Boolean(me.value?.account.deletion))

  function reportFirstLoadError (err: unknown) {
    if (isUnauthorized(err) && redirectToSignIn()) return
    firstLoadError.value = err
  }

  async function refreshMe () {
    loading.value = true
    try {
      me.value = await accountsApi.me()
      firstLoadError.value = null
    } catch (err) {
      reportFirstLoadError(err)
    } finally {
      loading.value = false
    }
  }

  async function refreshPrinters () {
    try {
      printers.value = await accountsApi.printers()
      printersLoaded.value = true
    } catch (err) {
      reportFirstLoadError(err)
    }
  }

  function retry () {
    firstLoadError.value = null
    reloadKey.value++
    refreshMe()
    refreshPrinters()
  }

  function askReauth (reason: string): Promise<ReauthBody | null> {
    const signIn = me.value?.sign_in
    return new Promise(resolve => {
      reauth.value = {
        open: true,
        needsCode: Boolean(signIn?.two_step),
        hasPassword: signIn ? Boolean(signIn.password ?? me.value?.account.has_password) : true,
        hasPasskey: (signIn?.passkeys ?? 0) > 0,
        reason,
        resolve
      }
    })
  }

  function submitReauth (body: ReauthBody) {
    const fn = reauth.value.resolve
    reauth.value = { open: false, needsCode: false, hasPassword: false, hasPasskey: false, reason: '' }
    fn?.(body)
  }

  function cancelReauth () {
    const fn = reauth.value.resolve
    reauth.value = { open: false, needsCode: false, hasPassword: false, hasPasskey: false, reason: '' }
    fn?.(null)
  }

  async function withReauth<T> (fn: (body: ReauthBody) => Promise<T>, reason = 'Confirm it’s you to continue.'): Promise<T | undefined> {
    if (!me.value || writesDisabled.value || reauth.value.open) return
    const account = me.value.account.id
    // Passkey step-up covers every change, recovery-code replacement included, for any account that
    // has a passkey. An account with none cannot be asked for one (that keeps first passkey setup possible),
    // so it falls back to the server's own reauth challenge (password / code), never to no check at all.
    const requirePasskey = (me.value.sign_in?.passkeys ?? 0) > 0
    const confirmed = async () => {
      const body = await askReauth(reason)
      if (!body || writesDisabled.value || me.value?.account.id !== account) return
      return fn(body)
    }
    try {
      if (requirePasskey) return await confirmed()
      return await fn({})
    } catch (err) {
      if (isUnauthorized(err)) {
        reportFirstLoadError(err)
        return undefined
      }
      if (requirePasskey || !isReauthRequired(err)) throw err
      return confirmed()
    }
  }

  const state: AccountPageState = {
    me,
    printers,
    printersLoaded,
    loading,
    online,
    writesDisabled,
    deleting,
    firstLoadError,
    reloadKey,
    reauth,
    reportFirstLoadError,
    retry,
    refreshMe,
    refreshPrinters,
    withReauth,
    submitReauth,
    cancelReauth
  }

  provide(KEY, state)
  provide('acctWritesBlocked', writesDisabled)
  return state
}

export function useAccountPage (): AccountPageState {
  const state = inject<AccountPageState | null>(KEY, null)
  if (!state) throw new Error('useAccountPage outside the account shell')
  return state
}
