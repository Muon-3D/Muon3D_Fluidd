import type { Page } from '@playwright/test'

export async function addVirtualAuthenticator (page: Page, transport: 'internal' | 'hybrid' | 'usb' = 'internal') {
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('WebAuthn.enable')
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport,
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true
      }
    })
    return {
      authenticatorId,
      cdp,
      async setUserVerified (isUserVerified: boolean) {
        await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified })
      },
      async remove () {
        try {
          await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId })
        } finally {
          await cdp.detach()
        }
      }
    }
  } catch (error) {
    await cdp.detach()
    throw error
  }
}
