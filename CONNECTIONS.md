# Connecting to a printer: the rules

Connecting is finished work. It may get faster or clearer. It must not stop working, get slower or ask less of a
printer before trusting it. This page says what holds that, and what to do when you change it.

## Rules

1. **Stability comes before speed, and speed before new things.** A change that makes one way faster and another less
   certain is not taken.
2. **Nothing unencrypted without a yes.** The person is told why the connection would not be secure and presses for it.
   Loading a page, reloading it or opening a link is not a yes. A yes counts for that one printer. The one thing that
   may be asked without it is who is there: a read of the printer's identity, which carries nothing of the person.
3. **Who answers at an address proves who it is before anything is sent.** A printer that answers at a saved or listed
   address under another identity is not opened.
4. **The stop never waits.** Not for a question, a probe, a sign-in, another way, or the page's own loading.
5. **A lost link is tried again within the same press.** The person does not have to press twice, and a page that was
   live comes back by itself.
6. **No late loading for connecting.** What a way needs is loaded with the app, so it works with no internet and does
   not wait for a download at the moment of the press.
7. **A way that cannot work says so.** The page gives the reason it knows, never a guess, and offers what does work.
8. **A chosen way is kept.** A Bluetooth connection that drops while it opens is made again from the radio within the
   same press. It does not move to the cloud by itself (KAN-13413).
9. **Nothing is taken down under a stop.** A connection is made afresh only once no stop is on its way. The stop waits
   for nothing (KAN-13413).
10. **One printer, one card.** A printer is one entry and one card, by its identity and not by its address or name
    (KAN-13412).
11. **A page speaks of its own printer.** The bar, the corner, the tab's title and the stop are for the printer the page
    shows, also while another one is still the connected one (KAN-13817, KAN-13413).
12. **Looking comes before "not found".** While a printer is still being looked for, the page says "Looking for ...",
    never "No printer called ..." (KAN-13770).
13. **The page does not leave by itself while a stop is on its way.** A reload or a sign-out that loads the page waits
    for the stop's answer (KAN-13866, KAN-13825).
14. **Where the person went, they stay.** "All printers" pressed while a printer is opening is not undone when the
    opening finishes (KAN-13863).
15. **A proven numeric address wins.** Where a printer's identity is known, a numeric address that proves it is taken
    over its `.local` name. The name finds the printer and is never waited for alone (KAN-13896).
16. **After a drop, the address says first who is there.** A printer that moved is looked for by its name, without
    taking over from anything the person is doing (KAN-13896).
17. **The stop keeps every way**, the name kept beside a numeric address included (KAN-13896).

## The ways

| Way | When | In the browser suite |
|---|---|---|
| Secure name | The printer has a certificate and the name resolves | yes |
| Second secure way, by printer number | The name is hidden and the printer offers it | unit tests only: no test browser can play the other side |
| Through the account | Signed in, printer linked and online | yes |
| Bluetooth | Near the printer, in a browser that has it | yes, with a stand-in radio |
| The printer's own page | Served by the printer | yes |
| The printer's hotspot | By address, on the hotspot | by address only |
| Unencrypted | Only after a yes, where the browser can | yes, Chromium only |

## The suite

```
npm run test:connections                        the guard, the unit tests, then three browsers
npm run test:connections -- --project=webkit    one browser
npm run test:connections -- --unit              no browser
```

- `e2e/connections/suite.json`: which files belong to it, and in which browsers each runs.
- `e2e/connections/ways.spec.ts`: one test for each way, with its time limit.
- `e2e/connections/budgets.ts`: the limits. They only go down.
- `e2e/connections/printer.ts`: the stand-in printer: answering, a name that does not resolve, an address that never
  answers, switched off and on again, another printer at the address. Use it for new tests.
- `e2e/connections/faults.json`: each repaired fault, what a person saw, and the tests that hold it.
- `e2e/connections/tests.txt`: the names of all tests in the suite.

A test that is red now and then is not dropped. It is named under `unsteady` in `suite.json`: it runs apart, its result
is shown in the run's summary, and it decides nothing. The mark is for a while only. It needs a ticket and a last day
(`until`) at most 14 days ahead, at most 3 tests can carry it at a time, and the guard turns red once that day has
passed. Naming one needs a line under "Changes to the suite". Stop tests outside this
suite that are also unsteady are under the same ticket (KAN-13784).

A single test that one browser does not run is named under `notIn` in `suite.json`, with the reason; adding one counts as
making the suite weaker.

CI runs it on every pull request:

| Check | What it runs | Part of **Build** |
|---|---|---|
| Connections | the guard's rules, the list of tests, the unit tests, and the browser tests in Chromium | yes |
| Connections in Safari and Firefox (being sorted) | the browser tests in WebKit and Firefox | **not yet** |

**Today only Chromium is held.** The second check is red when something fails, so a change can break a way in Safari or
Firefox and still pass **Build**. Read that check before a merge.

The rule for the second step (KAN-13772): each test that fails there gets the expectation that is right for that
browser, or a ticket for the fault. A test is not left out to make the check green. When both browsers are green, they
move into **Build** and the separate check goes.

After a merge into `develop` the long E2E run is skipped only when a pull request run already tested exactly the same
tree, all shards, green (`tools/e2e-already-green.mjs`). A merge that gives another tree is always tested. The
Connections job is not part of that: it runs on every pull request and on every push.

## Known faults

What is known to be wrong is held by a test with its right expectation and its ticket, named `known, KAN-...`. It
is marked as expected to fail at that expectation. When the repair goes in, the test passes, CI turns red, and the mark
comes off. The guard allows the mark only on a test whose name starts `known, KAN-...`.

None at the moment.

## When you change connecting

- **A new test:** add it, then `node tools/connections-guard.mjs --write`. A new file also goes into `suite.json`.
- **A repaired fault:** one test whose name starts with the ticket, with one line in `faults.json` saying what a person
  saw. It must fail without the repair.
- **Removing, renaming, skipping or changing an expectation, raising a time limit, or changing the suite's own files:**
  write it under "Changes to the suite" below, in the same pull request, with the reason. CI fails otherwise, and the
  reviewer judges the reason.

## Changes to the suite

Newest first.

- KAN-13772, what WebKit on a test machine cannot say, so that nobody digs again: 16 tests of the stop
  (`stop-on-landing-13510`, `places-13615`) drive fingers and a slow processor through Chrome's DevTools, which WebKit
  has not. Two-finger cases therefore stay untested in Safari's engine (tried once by hand: one tap on iPhone WebKit on
  the header's stop and on a card's stop sent one stop each). Safari's Tab skips buttons by default: Option+Tab reaches
  the stop, so `header-stop-13215` and `header-menus-13215` are red there with plain Tab. None of these is in the suite.
- KAN-14148, `route-hold.spec.ts`,
  "Bluetooth that goes quiet with the radio up says "Bluetooth dropped", moves nowhere, and Try Bluetooth again reconnects"
  counted two sessions for one press, once, in Firefox. Not explained. Its last assertion now prints the sessions; what
  it expects is unchanged.
- KAN-14111 (Firefox): the specs' stand-ins behave there as in Chrome. No test is left out.
  `e2e/fixtures.ts`: in Firefox an https page is refused the mock printer on loopback, as in Chrome; let through, the
  mock stood in as a second printer no spec had set up.
  `saved-stale-plain-12442.spec.ts`: the other printer's answer at the old address is served over loopback, since Firefox
  blocks the plain request before a stand-in hears it.
  `places-still-13648.spec.ts`: the test that holds a module back no longer waits for the page's "load", which Firefox
  does not give until the module has come.
  `route-hold.spec.ts`, "a permission refusal never moves the chosen route": the page's own update-status poll may fall
  among the two requests the test sends; only that name may come more than once. Seen red in Firefox and WebKit.
- KAN-13772: `e2e/playwright.config.ts` lets the dev server answer to the hosted test names (`.e2e.test`): Firefox kept
  the page's Host header when a spec handed the hosted page on, and was shown the server's "Blocked request" instead.
- KAN-14048, `page-target.spec.ts`, "${key} a key, its address names ${named} now, and where it was there answers: %s",
  the two cases with a key, the same entry, silent and locked: a stop now also goes to the printer's own saved home
  address where nobody was heard yet.
- KAN-14048, `stop-right-printer.spec.ts`, "with the socket to it still coming back: not confirmed yet, until the press
  ends": the stop goes to the printer's own saved home address for the same reason, and is never reported as confirmed
  by it, also at the end of the press. What was expected before is held by "with the socket still coming back to an
  address where another was heard: nothing sent, not confirmed yet, until the press ends".
- KAN-14048, `stop-access-offline.spec.ts`, "asks Muon3D all the same: the list may be out of date": the stop's ask for a
  grant now also carries the option to renew the sign-in at once, so the call expected has that second argument.
- KAN-14059: Control no longer sends a person to one printer's own address: the "Open its own page" and "open this
  printer by its IP address" links and the words about them are gone, in every browser. Instead: another try, linking the
  printer, the app, Chrome on a computer, and Bluetooth where the browser has it. The question about muon3d.local, the page
  for every printer on the network, stays where it was, as the last way. These tests held what was removed; each now
  expects what a person gets instead, or is gone with the thing it held.
  "a name that never answers is a slow printer, not the router: asked twice, then the line" (the slow line is now followed
  by the other ways: a network that keeps devices apart looks the same)
  "e2e/control/connect-direct-address-6283.spec.ts" (the helper for what is left after every way failed)
  "a browser with no way to do it says so, with the printer’s own page, and opens nothing"
  "a browser without Local Network Access: Bluetooth is the first button, the printer page on this network is still offered; nothing is dialled"
  "a picked Connect locally whose secure name does not answer stays local: the message and the other routes, nothing opened"
  "access refused in the browser: that is what is said, with the printer's own page one tap away"
  "an address that is not private is never tried"
  "beside this browser: says the router blocks the name, offers the routes, and opens the printer page only on a click"
  "found nowhere: says where it looked and offers the printer's own page, not the shared muon3d.local question"
  "found nowhere: says where it looked, with its own page"
  "is blocked when the browser refuses the page's own printer by IP at once"
  "is not blocked when the printer answers by IP"
  "is the http address when the name did not resolve, and the secure name only for a refused permission"
  "leaves Fluidd where it was, and offers no printer address, when the browser blocks it"
  "not detected nearby: asks, as before, and the chooser is never opened"
  "the permission by name when that is what stopped it, refused or not yet given"
  "the person refused the browser question: the permission line, the printer page and Bluetooth; nothing is dialled"
  "with the question put away says that, and keeps the choice to go without (KAN-12812)"
- KAN-13965: `.github/workflows/connections.yml` gives the unit tests of connecting 20 minutes, not the job's 10, and
  says "took too long" when they are stopped by that, so that a slow machine does not look like a failed test.
- KAN-13772: WebKit does not run these, and `connections/no-plain-way.spec.ts` holds what a person sees there instead.
  They all go by an address without encryption, which Safari cannot ask from the hosted page; the `bluetooth-on-its-page`
  ones also need a Bluetooth that Safari does not have. `e2e/playwright.connections.config.ts` now matches a title
  written with a placeholder.
  "KAN-13413: Bluetooth stands first, the unencrypted way last, and one press opens the printer"
  "KAN-13413: all of it fits a small phone, and the emergency stop and what the press risks stay in sight with "Why?" open"
  "KAN-13413: a browser without Bluetooth offers the next best way first, and one line says what to use"
  "KAN-13413: after a reload the page says what to do, "Try again" opens the list, and nothing claims to be connected"
  "Chrome with Local Network Access: its page says why, explains the browser question, and connects by address after "Connect anyway" (KAN-13413)"
  "already allowed, Auto, the name blocked and Muon3D ${how}: a click on the printer leads to its page, and "Connect anyway" connects by address, last"
  "another printer answers at that address: it is never shown as this one, and its page says so without offering it"
  "an address that is not private is never tried"
  "by address: its page says it is opening while the printer is slow to answer, then the tile says Ready"
  "the service lists no nearby row, but a known 192.168.137.x address (a Windows hotspot): the secure name fails, its page asks, then it connects by address"
  "from the list: its state is read by itself, a click opens it in place, and the entry follows it"
  "not on the service's list: found by its own .local name"
  "another printer has its old address and it is off: that one is never opened, and the page says where it looked"
  "before the browser's question is answered the card says to open it, and opening it works"
  "its own page address: asks for the click, then opens; a reload comes back to it"
  "still connects when the secure name does not resolve and Muon3D is out of reach, and alone says "without encryption""
- KAN-13772: `.github/workflows/connections.yml` takes the number of parts and of tries from its caller, and
  `.github/workflows/connections-engines.yml` runs WebKit and Firefox in 12 parts with one try each, so that a run lists
  every red. Chromium, which `Build` requires, runs as before in 6 parts with one retry.
- First version. No test is left out of a browser beforehand: what is red in one is listed on its ticket.
- First version names one test unsteady: the stop on a locked printer's card (KAN-13784), until 2027-01-02.
