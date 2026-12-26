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

**Today only Chromium is held.** The second check is red when something fails, and some tests do fail there: several
expect a way that only Chromium offers, and in Firefox the hosted page does not appear in many tests, for a reason not
yet known. So a change can break a way in Safari or Firefox and still pass **Build**. Read that check before a merge.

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

- KAN-14059: Control no longer sends a person to a printer's own address (Jack's standing rule): the "Open its own page"
  and "open this printer by its IP address" links, the muon3d.local question and button, and the words about them are
  gone, in every browser. Instead: another try, linking the printer, the app, Chrome on a computer, and Bluetooth where
  the browser has it. These tests held what was removed; each now expects what a person gets instead, or is gone with
  the thing it held.
  "a browser with no way to do it says so, with the printer’s own page, and opens nothing"
  "a browser without Local Network Access: Bluetooth is the first button, the printer page on this network is still offered; nothing is dialled"
  "a picked Connect locally whose secure name does not answer stays local: the message and the other routes, nothing opened"
  "a printer the service does not put on this network: says so, with no muon3d.local question"
  "access refused in the browser: that is what is said, with the printer's own page one tap away"
  "an address that is not private is never tried"
  "asks its .local name, where the service lists it, and the saved address, held to its EndpointId, and opens it"
  "beside this browser: says the router blocks the name, offers the routes, and opens the printer page only on a click"
  "e2e/control/connect-direct-address-6283.spec.ts"
  "found nowhere: says where it looked and offers the printer's own page, not the shared muon3d.local question"
  "found nowhere: says where it looked, with its own page"
  "is blocked when the browser refuses the page's own printer by IP at once"
  "is not blocked when the printer answers by IP"
  "is the http address when the name did not resolve, and the secure name only for a refused permission"
  "is the only address the tab is sent to, and only when asked for"
  "leaves Fluidd where it was, and offers no printer address, when the browser blocks it"
  "not detected nearby: asks, as before, and the chooser is never opened"
  "the permission by name when that is what stopped it, refused or not yet given"
  "the person refused the browser question: the permission line, the printer page and Bluetooth; nothing is dialled"
  "then asks about muon3d.local, and says the permission line when it was refused"
  "with the question put away says that, and keeps the choice to go without (KAN-12812)"
- KAN-13965: `.github/workflows/connections.yml` gives the unit tests of connecting 20 minutes, not the job's 10, and
  says "took too long" when they are stopped by that, so that a slow machine does not look like a failed test.
- First version. No test is left out of a browser beforehand: what is red in one is listed on its ticket.
- First version names one test unsteady: the stop on a locked printer's card (KAN-13784), until 2027-01-02.
