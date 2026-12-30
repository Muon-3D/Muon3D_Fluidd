import { computed, inject, onBeforeUnmount, provide, ref, set, type ComputedRef, type Ref } from 'vue'
import {
  accountsApi,
  ApiProblem,
  confirmationMessage,
  isReauthRequired,
  isUnauthorized,
  redirectToSignIn,
  type AccountMe,
  type AccountPrinter,
  type ReauthBody
} from '../../services/account-api'
import { startAccountView, takeAccountChange } from '../../services/shown-account'
import { clearGeneration, TOKEN_KEY } from '../../services/api'
import { showToast } from '../../ui/toast'

type ConfirmationMode = 'passkey' | 'password-only' | 'password-code' | 'enroll' | 'code' | 'password' | 'method' | 'normal'

export function hasStaffRole (me: AccountMe | null) {
  return Boolean(me?.staff_roles?.length || me?.staff_role || me?.account.staff_role)
}

export interface ReauthPrompt {
  open: boolean
  needsCode: boolean
  codeOnly?: boolean
  recentOnly?: boolean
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
  deferLoadError?: (err: unknown) => boolean
  reportFirstLoadError: (err: unknown) => void
  retry: () => void
  refreshMe: () => Promise<void>
  refreshPrinters: () => Promise<void>
  withReauth: <T>(fn: (reauth: ReauthBody) => Promise<T>, reason?: string, mode?: ConfirmationMode) => Promise<T | undefined>
  submitReauth: (body: ReauthBody) => void
  cancelReauth: () => void
}

export const ACCOUNT_PAGE_KEY = Symbol('AccountPageState')
const KEY = ACCOUNT_PAGE_KEY

export function provideAccountPage (): AccountPageState {
  const view = startAccountView()
  const onStorage = (event: StorageEvent) => {
    if (event.key === TOKEN_KEY && event.newValue) {
      accountsApi.me().catch(() => { /* The next request checks the profile again. */ })
    }
  }
  window.addEventListener('storage', onStorage)
  onBeforeUnmount(() => {
    window.removeEventListener('storage', onStorage)
    view.close()
  })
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
    if (state.deferLoadError?.(err)) return
    if (isUnauthorized(err) && redirectToSignIn()) return
    firstLoadError.value = err
  }

  async function refreshMe () {
    loading.value = true
    try {
      const current = await accountsApi.me()
      me.value = current
      const change = takeAccountChange()
      if (change) {
        const label = current.account.email || current.account.name
        const text = change === 'sign-out'
          ? `You’re still signed in as ${label}. Choose Sign out again to sign out of this account.`
          : `You’re now viewing ${label}.`
        showToast({ kind: 'info', text })
      }
      const initial = current.account.images
      accountsApi.images().then(images => {
        if (me.value === current && current.account.images === initial) set(current.account, 'images', images)
      }).catch(() => { /* An older console has no custom images. */ })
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

  function askReauth (reason: string, mode: ConfirmationMode): Promise<ReauthBody | null> {
    const signIn = me.value?.sign_in
    const hasPassword = signIn ? Boolean(signIn.password ?? me.value?.account.has_password) : true
    const hasPasskey = (signIn?.passkeys ?? 0) > 0
    if (reauth.value.open) return Promise.resolve(null)
    return new Promise(resolve => {
      reauth.value = {
        open: true,
        needsCode: mode === 'password-code' || (mode !== 'password-only' && Boolean(signIn?.two_step)),
        hasPassword: mode !== 'passkey' && mode !== 'code' && hasPassword,
        hasPasskey: !['password', 'password-code', 'password-only', 'code'].includes(mode) && hasPasskey,
        codeOnly: mode === 'code',
        recentOnly: mode === 'enroll' && !hasPassword && !hasPasskey,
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

  async function withReauth<T> (
    fn: (body: ReauthBody) => Promise<T>,
    reason = 'Confirm it’s you to continue.',
    mode: ConfirmationMode = 'normal'
  ): Promise<T | undefined> {
    const account = me.value
    const generation = clearGeneration()
    const methods = account?.sign_in
    const staff = hasStaffRole(account)
    const needsPasskey = mode === 'passkey' || (staff && Boolean(methods?.passkeys) && ['enroll', 'method', 'password'].includes(mode))
    const needsPassword = mode === 'password-only' || mode === 'password-code' || (mode === 'password' && methods?.password)
    try {
      if (mode === 'enroll' && staff && !methods?.passkeys && !methods?.two_step) {
        showToast({ kind: 'error', text: 'Ask your account administrator to help you add a first passkey.' })
        return
      }
      if (needsPasskey && !await askReauth('Confirm with a passkey you had before signing in.', 'passkey')) return
      let body: ReauthBody | null = {}
      if (needsPassword || mode === 'code' || (mode === 'enroll' && !needsPasskey)) {
        body = await askReauth(reason, mode)
      } else if (!needsPasskey) {
        // Existing recent sessions can perform ordinary changes without a prompt.
        try {
          return await fn({})
        } catch (err) {
          if (!isReauthRequired(err)) throw err
          const secondFactor = err instanceof ApiProblem &&
            (err.code === 'second_factor_required' || err.ext.code === 'second_factor_required')
          if (secondFactor && !methods?.two_step) {
            showToast({ kind: 'error', text: 'Turn on two-step verification in Sign-in & security and try again.' })
            return
          }
          const codeOnly = secondFactor || (mode === 'method' && staff && !methods?.password && methods?.two_step)
          body = await askReauth(reason, codeOnly ? 'code' : 'normal')
        }
      }
      if (!body || writesDisabled.value || generation !== clearGeneration() || account?.account.id !== me.value?.account.id) return
      return await fn(body)
    } catch (err) {
      if (mode !== 'enroll' && isUnauthorized(err)) {
        reportFirstLoadError(err)
        return
      }
      if (err instanceof ApiProblem && err.code === 'scope_exceeds_session') throw err
      if (err instanceof ApiProblem && (err.status === 403 || mode === 'enroll')) {
        showToast({ kind: 'error', text: confirmationMessage(err) })
        return
      }
      throw err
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

/** Re-evaluate the age of the account snapshot while the list stays open. */
export function useReadingClock () {
  const now = ref(Date.now())
  const timer = window.setInterval(() => { now.value = Date.now() }, 1000)
  onBeforeUnmount(() => window.clearInterval(timer))
  return () => Math.max(now.value, Date.now())
}
