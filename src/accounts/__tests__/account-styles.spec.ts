import { describe, expect, it } from 'vitest'
import postcss from 'postcss'
import { accountsStyles } from '../../../vite.config.accounts-css'

describe('standalone Accounts styles', () => {
  const source = [
    '.v-application.theme--dark,.v-card{color:red}',
    '.v-btn:hover,.v-list__tile{color:green}',
    '.inv-list{color:blue}',
    '.auth-link:not(.v-btn){text-decoration:none}'
  ].join('')
  const compile = (from: string) => postcss([accountsStyles()]).process(source, { from }).css

  it('keeps the theme and account selectors in the shared imports without shipping unused widget rules', () => {
    expect(compile('src/accounts/styles/accounts.scss')).toBe(
      '.v-application.theme--dark{color:red}.inv-list{color:blue}.auth-link:not(.v-btn){text-decoration:none}'
    )
  })

  it('leaves the same widget rules intact outside the accounts stylesheet', () => {
    expect(compile('src/scss/muon3d.scss')).toBe(source)
  })
})
