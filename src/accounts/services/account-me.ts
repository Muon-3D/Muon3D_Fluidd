/** What `GET /v1/me` answers. Types only, in a file of their own, so that the shown account and the account API need not import each other. */
export interface AccountDeletion {
  requested_at: number
  delete_after: number
}

export interface ProfileImages { picture?: string, banner?: string }

export interface AccountProfile {
  images?: ProfileImages
  id: string
  email: string
  name: string
  display_name?: string
  avatar_url?: string | null
  created_at?: number
  email_verified?: boolean
  has_password?: boolean
  two_step?: boolean
  password_changed_at?: number | null
  deletion?: AccountDeletion | null
  staff_suspended?: boolean
  staff_role?: string | null
}

export interface AccountApprover {
  id: string
  name: string
  app?: string
  created_at?: number
  last_used_at?: number | null
}

export interface AccountSignInInfo {
  approvers?: AccountApprover[]
  app_approval?: boolean
  authenticator?: boolean
  password: boolean
  passkeys: number
  identities: string[]
  two_step: boolean
  recovery_left?: number
  email_links?: boolean
}

export interface AccountMe {
  account: AccountProfile
  email_verified?: boolean
  passkey_prompt?: 'show' | 'hidden'
  staff_role?: string | null
  staff_roles?: string[]
  sign_in?: AccountSignInInfo
  two_step?: { enabled: boolean, recovery_left: number | null, recovery_generated_at: number | null } | null
  email_pending?: { address: string, expires_at: number } | null
}
