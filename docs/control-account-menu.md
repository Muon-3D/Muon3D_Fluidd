# Muon3D header

The left button opens the product selector. Control, Discover, Design,
Slicer, Phone app and Store are public. Discover opens
[models to print](https://library.muon3d.com/discover). A divider separates Fleet, Admin and Observability
when the current session permits them. Account belongs in the right menu.
A product with a null address stays hidden.

The right button identifies the session. [Library](https://library.muon3d.com/)
appears first below the account card, with the description “Your files and
projects”. Signed out, open the menu beside Sign in to reach the same
destination. Library handles signing in and returning to your files.

The other common actions are My account,
My models, My printers, Theme, Help centre, Keyboard shortcuts, Settings and
Sign out. My models opens the owner's Library. My printers opens Control.
My account always opens the accounts site.

Control keeps its printer controls, session card and sign-out actions. Owners
also see Share printers, including pending invitations. Settings opens
Appearance and, when signed in, Sign out and forget this device. Guests can
sign in, create an account or open Settings. Printer-local login stays
separate. Leaving Control with unfinished work opens other sites in a new
tab. The check runs again when a link is activated.

The sign-out confirmation, signed-out screen and fallback staff page
use the same Vue header as the accounts site. Choosing Sign out on the
confirmation page focuses the existing confirmation button. Only its
own press signs out. A recovery form opened from email keeps a local
back link while processing the one-time code.

## Using the header

Load the following script and stylesheet before other scripts and styles in
the head. In Control the build inlines both to preserve its startup path.
Its source template also carries startup recovery. Leave that file and
its lifecycle alone. The Vite adapter in `scripts/control-entry.mjs`
selects only the old theme, brand styles, tabs and progress artwork in
memory. A checksum rejects any change to those fragments. Review the
boundaries and the resulting page before updating the checksum. The
Control app inherits the existing root, with the browser metadata and
legacy theme writer delegated to the shared head.

```html
<script src="/img/muon/v1/muon3d.theme.js"></script>
<link rel="stylesheet" href="/img/muon/v1/header.css">
```

A sign-in return that can be a visible tab or popup is the exception to
the script order. Set a no-referrer policy before any assets and start the
existing first-party handoff first. Its script and the display assets are
the only three resources declared on these pages. A logout frame needs
only its own script. Do not add a session lookup or navigation to either.

Use a loading placeholder until the application is ready.

```html
<div class="mh-loading mh-page" role="status" aria-label="Loading"></div>
```

Leave the mark empty for the moving track. When a download has a measured
total, place a native progress element with class `mh-track`, its value, maximum
and accessible name inside the mark. This replaces the animation.

Use the two slots of `mountHeader` from `src/services/suite/header.ts`.
The host supplies the authenticated person, deployment links, product tools
and commands. The React adapter uses the same two slots. Use `replace` for
a full session snapshot, `update` for a partial change, `close` on navigation
and `destroy` at unmount. An absent person means checking, null means
signed out. Keep local styles off the slots, menu items and loading state.

The shared head owns the SVG tab icon, the browser colour and the light,
dark or automatic setting. On accounts, the parser runs
`/accounts/theme-boot.js` at the start of the body. That adapter only
applies the resolved colours to Vuetify while the app loads.

The head reads one display preference across the listed HTTPS sites
and uses local storage on isolated hosts. The one-year Secure cookie
`__Secure-muon3d-theme` contains only `light`, `dark` or `auto`. Browsers
send it to HTTPS hosts under muon3d.com. Read it as untrusted input. The value has no identity or
permissions. Each site authorises requests independently. Limited sessions
can supply a filtered list of staff product IDs. Missing grants show only
public destinations.

## Publishing a change

Edit the renderer, lists and CSS here. Edit the head script, outlined wordmark
and React adapter in `scripts/templates`. Use the locked dependencies already used by
the build. Prepare and check a complete release from this repository.

```sh
node scripts/release-muon-header.mjs --pin
node --test scripts/test-muon-header.mjs
node scripts/check-muon-header.mjs
```

Pass one or more other web roots to the release script. Each target gets
the same files and offline verifier. For example, with adjacent checkouts
of the projects, the command is

```sh
node scripts/release-muon-header.mjs ../muon-admin ../muon-observe \
  ../muon-fleet/fleet-console ../muon3d-model-service/web \
  ../muon3d-design-app/web ../muon3d-slicer/web ../muon-link-cloud
```

The service target gets only the staff discovery list and its checksum.
To compare the same checkouts without writing to them, put `--check`
before the first path. This catches two otherwise valid releases at
different versions. It uses this checkout's verifier and pinned checksums.

Each site's normal test and build commands verify its pinned copy before
starting. Run the checks and commit the changed files together. Serve the
release's `img/muon/v1` directory together with its HTML. These paths are
unhashed and should revalidate on a fresh visit.

## Your library in the bar

A signed-in person has a small link to the Library directly left of the account
circle (KAN-14887). Signed out it is absent. The shared header hides it below
390 px. Control's own bar shows it only where it takes no room from the
emergency stop, the printer switcher, the search or the product name
(`src/components/muon-cloud/fit-in-bar.ts`); otherwise the account menu's
Library row is the way. A phone's printer page has neither an account button
nor the link.

## Browser comparison

Open `/header-comparison.html` on the development server. The page draws
all eight product slots with a synthetic session and no account request.
The Playwright probe exercises keyboard focus, both palettes, narrow
screens, clipped drawings and the first frame across intercepted origins.
It records screenshots and a timing sample as test attachments.

```sh
node node_modules/@playwright/test/cli.js test --config e2e/playwright.config.ts control/header-comparison.spec.ts
```
