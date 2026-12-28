// Only the local Accounts fake supplies the phone side of this flow.
export const phoneApprovalEnabled = import.meta.env.DEV &&
  (import.meta.env.VITE_ACCOUNTS_E2E === true || import.meta.env.MODE === 'test') &&
  import.meta.env.VITE_ACCOUNTS_PHONE_APPROVAL === 'true'
