/**
 * KAN-14059: Control sends nobody to one printer's own address. Every place that sends the tab, or opens one, is named
 * here with where it goes: a new one has to say so too.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(__dirname, '..')

/** Leaving the page, or opening another. */
const LEAVES = /window\.open\(|location\.(assign|replace)\(|window\.location(\.href)?\s*=[^=]|=>\s*window\.location\.assign/
/** A link built from an address. */
const BUILT_HREF = /:?href=("|')?`?https?:\/\/\$\{|href="http:\/\/['"]?\s*\+/

/** The files that may, and where they send the person. None goes to one printer's address. */
const ALLOWED: Record<string, string> = {
  'accounts/components/AuthScreens.vue': 'the account site’s own sign-in steps',
  'accounts/router.ts': 'the account site’s own pages',
  'accounts/services/account-api.ts': 'the account site’s sign-in',
  'accounts/services/providers.ts': 'a sign-in provider, through this origin',
  'accounts/views/Confirm.vue': 'the account site or muon3d.com, after confirming',
  'accounts/views/account/AccountShell.vue': 'the account site’s sign-in',
  'components/layout/CommandBar.vue': 'this Control’s own routes and fixed links',
  'components/layout/SecureAddressBanner.vue': 'only on a page the printer itself served: the same printer, encrypted (KAN-2198)',
  'components/library/v2/MuonLibrary.vue': 'a public library card',
  'components/widgets/filesystem/setupMonaco.ts': 'a link written in an opened file',
  'components/widgets/wifi/WifiPlainSend.vue': 'only on a page the printer itself served: the same printer, encrypted',
  'mixins/library-publication.ts': 'a public library card',
  'router/index.ts': 'the admin and account sites, and this Control’s own paths',
  'services/account/sign-out.ts': 'this Control’s signed-out page',
  'services/admin/client.ts': 'the admin sign-in',
  'services/muon-cloud/centralLogin.ts': 'the account sign-in',
  'services/muon-cloud/muon-local.ts': 'muon3d.local, the page for every printer on the network, after the person said yes',
  'services/muon-cloud/state.ts': 'this Control’s signed-out page',
  'services/muon-setup/arrival.ts': 'the printer’s own page at the address the set-up page itself came from, nowhere else',
  'util/stale-build.ts': 'this page again, after a deploy',
  'views/Camera.vue': 'a snapshot picture of the open printer’s camera, not a page',
  'views/SignIn.vue': 'the account sign-in',
  'views/SignedOut.vue': 'this Control, signed in',
  'views/Slice.vue': 'the public Library'
}

function files (dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (entry.name === '__tests__' || entry.name === '__dev__' || entry.name === 'vendor') return []
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return files(path)
    return /\.(ts|vue)$/.test(entry.name) ? [path] : []
  })
}

const matching = (pattern: RegExp) => files(SRC)
  .filter(file => readFileSync(file, 'utf8').split('\n').some(line => !/^\s*(\*|\/\/|<!--)/.test(line) && pattern.test(line)))
  .map(file => relative(SRC, file).replace(/\\/g, '/'))
  .sort()

describe('no way to one printer’s own address (KAN-14059)', () => {
  it('only the named files send the tab anywhere or open one', () => {
    expect(matching(LEAVES)).toEqual(Object.keys(ALLOWED).sort())
  })

  it('no link is built from an address', () => {
    expect(matching(BUILT_HREF)).toEqual([])
  })
})
