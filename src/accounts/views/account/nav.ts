export interface AccountNavItem {
  id: string
  label: string
  phoneLabel: string
  to: string
  icon: string
}

export const ACCOUNT_NAV_ITEMS: readonly AccountNavItem[] = [
  { id: 'overview', label: 'Overview', phoneLabel: 'Overview', to: '/account', icon: 'layout-dashboard' },
  { id: 'profile', label: 'Profile', phoneLabel: 'Profile', to: '/account/profile', icon: 'id-card' },
  { id: 'security', label: 'Sign-in & security', phoneLabel: 'Sign-in & security', to: '/account/security', icon: 'shield' },
  { id: 'sessions', label: 'Devices & sessions', phoneLabel: 'Devices', to: '/account/sessions', icon: 'laptop' },
  { id: 'apps', label: 'Connected apps', phoneLabel: 'Connected apps', to: '/account/apps', icon: 'blocks' },
  { id: 'printers', label: 'Printers', phoneLabel: 'Printers', to: '/account/printers', icon: 'printer' },
  { id: 'organisations', label: 'Organisations', phoneLabel: 'Organisations', to: '/account/organisations', icon: 'users' },
  { id: 'privacy', label: 'Privacy & data', phoneLabel: 'Privacy & data', to: '/account/privacy', icon: 'lock' },
  { id: 'notifications', label: 'Notifications', phoneLabel: 'Notifications', to: '/account/notifications', icon: 'bell' }
]
