import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AboutSettings from '../AboutSettings.vue'

describe('About settings', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('shows the version and full commit and opens Licences under the app base', () => {
    const commit = 'abcdef0123456789abcdef0123456789abcdef01'
    vi.stubEnv('VERSION', '1.2.3')
    vi.stubEnv('HASH', 'abcdef0\n')
    vi.stubEnv('BUILD_COMMIT', commit)
    vi.stubEnv('BASE_URL', '/control/')

    const card = mount(AboutSettings)
    const version = card.get('[data-tid="about-version"]')
    expect(version.text()).toBe('Muon3D Control v1.2.3-abcdef0')
    expect(version.attributes('data-build-commit')).toBe(commit)
    expect(card.get('a').attributes()).toMatchObject({
      href: '/control/licences.html',
      target: '_blank',
      rel: 'noopener'
    })
    card.destroy()
  })
})
