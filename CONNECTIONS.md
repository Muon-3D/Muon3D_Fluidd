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
   Each press also opens a connection of its own to the printer (KAN-14154, `src/services/control/stop-socket.ts`): a new
   WebSocket, beside every other way and with no other request before it. It asks there who it is. This printer gets the
   stop at once, another one nothing, and one that does not say within 1.5 s gets it but is never called stopped. It is made
   once a press, subscribes to nothing, and is closed when the press ends. A browser makes one connection at a time to one
   address, so the page's own attempt that has hung there for over a second makes room. To other addresses the whole page
   has at most four of them being made at once, however many presses there are; each has 1.5 s to open, so a press of 6 s
   can make about 16, one after the other. They take no room from the page's requests.
   A sign-in goes over it only once this printer has said there who it is, right before the stop. At the printer's own
   secure name it also goes to one that refuses to say so without: then it is asked again. So a protected printer that
   refuses everything without a sign-in is reached this way from control.muon3d.com, and not from its own page over plain
   http; the other ways stay as they are there.
   "Stopped" by an address's word holds only while one printer names itself there: where two do so in one press, over
   whichever connections and in whichever order, it is not confirmed, and is taken back if it was said. The word of a printer's
   own key or of its secure name stays, before or after that, and the other printer is named beside it. An id that is learned
   during the press proves nothing. A printer saved without one, whose connection is made again during the press, is "Stopped"
   only by the very name it is saved under (KAN-14192).
   What counts as the printer's own word (KAN-14331, `src/services/control/__tests__/stop-own-word.spec.ts`):
   - A connection made during the press, and a request that is sent again, are judged by what was asked after they went out,
     never by an answer shared from before. The address speaks for the page's connection only while that is still open.
   - Everybody who names themselves at an address during the press counts, whoever heard it: the stop's own ways, the page's
     connection, also one that is left, and the check after opening.
   - After "Stopped" by an address's word the address is asked once more, for at most a second. The notice does not wait for
     it, and nothing is sent for it. A printer's own key or secure name is not asked about. An answer to a question asked
     earlier, beside a stop or for a stop sent again, counts as well, also after that second and after "Stopped" by another
     press's word: another printer named there takes "Stopped" back, until `mayTakeBackUntil` (KAN-14583; see the list of
     what one way learns and another reads, below).
     After a press that ended not confirmed, another printer that answers late that it took the stop is named too: words only,
     and only on that press's own notice.
   - Only the id a press had confirms it. A printer whose id is learned meanwhile gets the stop too, and is said to have
     stopped by its own name; the one that was pressed is then "not confirmed". The same goes for another press's word.
   - A printer saved without an id is not called stopped where the one that answers has an id another saved entry holds, or
     calls itself by another real name, with an id or without. Both still get the stop. For one saved with an id, another real
     name counts where it comes without an id (KAN-14344).
   - An id that is only what the address said before the press opens that printer's own ways at once, and confirms nothing.
   What a real name is stands in one place, for sending and for confirming (KAN-14344, `src/services/control/real-name.ts`):
   never the product's, the apps' or Klipper's and Moonraker's default name, nor an address. In doubt the stop goes.
   A printer that was set up afresh has a new id at its old address. Where the one that answers at the address this printer
   is saved at, or on its open connection, has an id nobody here knows, it gets the stop whatever name it gives, or none, and
   whatever the lists still say: being online in the account proves nothing. Only once this printer has proved itself by its
   own key in the same press does nothing more go there, and that proof is never waited for. It is "not confirmed". By this
   printer's own saved name, or the last one it gave itself, the notice says to add it again; by another name, that a
   different printer is at its address (KAN-14344, KAN-14583).
   Only the word changes with all this. A press that is not confirmed goes on trying by its own ways until its time is over.
   An address that has said it is another printer saved here gets nothing for that answer, and one nobody here knows that has
   taken the stop there gets no second one. For a printer with an id its own address is still asked again before each try,
   for the rest of the press, and every answer counts by itself: the stop goes there again the moment it names this printer,
   or one nobody here knows that has not taken it there yet. Nothing else is held back for this, and only while the asking
   goes on (`src/services/control/emergency-stop.ts`, `backThere`). A printer saved without an id is not asked on this way
   yet: once another printer has answered at its address, its request way there still ends for that press. A connection
   made again to that address during the press counts as the address, by the same rules (`backOnSocket`). While another
   printer saved here answers there and nothing has confirmed this one, the notice says at once that a different printer is
   at its address; no send waits for that. How often and when each way sends is in `stop-table.spec.ts`.
   What one way learns and another reads before it sends or ends. A way that has not sent is held back only by a printer
   saved here as another one, heard at that very address or connection; by its own answer; or by a proven stop of this
   printer. For a printer saved without an id, nothing heard or stored before the press holds back a silent or locked
   address. In `src/services/control/emergency-stop.ts` unless named:
   - `elsewhere`: an address where another printer answered. Written for a printer saved here as another one, for one the
     person said this is not, and where one took the stop. Read by the request ways to that address; the one to this
     printer's own address asks on (`backThere`).
   - `savedOtherAt` (`heldThere`): of those, where a printer saved here as another one answered. The only thing that holds
     back the stop's own connection when it says nothing, and the page's connection.
   - `tookHere` and `refusedThere`: who took or refused the stop there; each request way keeps its own, from its own answer,
     and no other way reads them. A connection made again is judged by what it says itself (`backOnSocket`).
   - The shared answer of who is at an address: one question an address, shared for one second after its answer
     (`WHO_STANDS_MS`). It is asked beside each stop, never before it. A way whose stop has been answered waits for it before
     its next try, for 1.5 s at most (`WHO_MS`): no first send waits for it, and asking on always asks afresh.
   - The end of a press: "Stopped" by an address's word asks that address once more, for one second (`ONCE_MORE_MS`). The
     press ends when that second is over, not when "Stopped" shows (`pressOver`, `over && onceMore !== 'open'`): after it
     nothing is sent, and nothing is held or kept for another press, neither who was seen nor who was last named at the
     address. "The rest of its press" means up to that end.
   - What takes "Stopped" back never ends before `mayTakeBackUntil` (6 s after the press, 10 s where the address is asked
     first, and at least to the end of the second asked once more); only the printer's own key, proving it, settles it
     first. A name, or an answer that shows another printer at that address, takes it back until then, also once the press
     is over and whichever way it came: the page's connection, the answer of who is there, a way's answer, also one that
     came late (`withdraw`, `lateWord`). A guard on `over` may stand only in front of a send or a note for another press.
     Where "Stopped" stands and an answer that came once the press was over names another printer that took the stop,
     the notice names that printer beside it. Words only.
     After a press that ended not confirmed, such a printer is named as well (`lateWord`): words only.
   - `stoppedAt` (`printerStopped`): the printers that have said, by their own word, that they stopped, for as long as the
     page is open. What goes by such a printer's key ends, in this press and in any other under way, and a later press goes
     by that key only where it was kept after that. That is a proven stop of that printer, never of another.
   - Aborts: this printer's own ways share one (`ownWays`), each kept key's ways one (`keyWays`), and an id learned in the
     press its own. All of them, and the press's own, end when the press expires (`end`). `ownWays` also ends once this
     printer has stopped by the word of a connection while a kept key's printer is still silent (`stoppedBeside`); a kept
     key's once that printer has said it stopped (`keyDone`); a learned id's once it has stopped. A send by a guess the
     address has never named has its own, ended when the guess is dropped; and a send that may wait beside a later one has
     its own, ended when three wait and a fourth try comes (rule 5).
   - The person's word that this is not a given printer (`notSame`, for an entry without an id; `saidNo` for a kept key):
     a way asks the address first, and one of those printers there gets nothing; a kept key that the person said no to is
     not tried. It holds only for that entry.
   - The questions of who took a stop (`holding`): while one is open and no other printer has been named, a way's next try
     waits for it, until `HOLD_MS` (1.5 s) after the press at most, all of them together. No first send waits.
   - `done`, a printer that has stopped (`late`, `needless`): a proven stop.
   - `addressDone`: one record per address, not per printer. Any confirmed stop at the address, by another press and
     whatever its id, ends this press's way to that address. The other ways of the press go on.
   - A send beside an unanswered one (no answer for 2 s): the question of who is there that went with the earlier send
     has had its 1.5 s by then, so no next try waits for it or starts one to wait for. A "stopped" that comes after
     the next try has gone is judged by what was asked with its own send (`told`).
   - The kept keys' marks (`dropped`, `finished`, `heldBack`, `saidNo`): each key way's own answer, or the person's word.
   - A connection left (`leftBehind`): it named a printer saved here as another one.
   - In `stop-ways.ts`:
     - the last printer named at an address before the press (`anotherLastAt`) asks first only where it is saved here, and
       only for a printer with an id. Being online in the account or in a list holds nothing back;
     - a forgotten entry without an id counts as a printer saved without one: silent or locked, its address gets the stop
       (`atLostAddress`);
     - a key way does not dial an address again where its own dial met another printer (its own answer). For the other
       ways that counts (`metAnother`) only where the address then names a printer saved here as another one: the dial
       itself does not say which printer it met, so the address is asked, and nothing waits for that;
     - a key that the printer did not know holds back that way's next dial for `UNKNOWN_KEY_GAP_MS` (10 s) from the
       refusal (`notKnown`), and only within that press: every press clears it and dials each way afresh. Over the local
       network that wait is for the ordinary path at that one address; the stop's own path has none.
   - In `stop-socket.ts`: one connection of the stop's own per address is shared only while it is being made (`making`).
     Who is there is asked once it opens, so after every press that shares it has joined. A press that comes once it has
     opened gets a connection of its own and asks afresh: nothing said before a press holds anything back in it.
   - The report a way gets (`gone`, `needless`) reads these records too: it is listed with them, as a way's reader can sit
     behind such a callback in another file and so be missed when the records are only looked up by name.
5. **A lost link is tried again within the same press.** The person does not have to press twice, and a page that was
   live comes back by itself.
   A stop that has no answer for 2 s holds back none after it (`ANSWER_WITHIN_MS`, `src/services/control/emergency-stop.ts`,
   `go`), at an address, also a saved or listed one that the way asks itself (`asksItself`), and over a connection that is
   open already (`open`): the way's next try goes beside it at its usual
   time. Its answer still counts when it comes, judged by its own send, as any other answer; once the press is over it may
   only take "Stopped" back. A way is counted as ended once, when it tries no more and nothing it sent still waits. At most
   three of one way's sends wait at once (`AT_ONCE_PER_WAY`), so that the page's own requests to the address still find a
   place: the next try never waits, it takes the place of the oldest that has left, which is ended. That one counts as left
   with no answer, never as refused or not sent, and what it answers later is judged by nothing. One still on its way out,
   such as one waiting for a grant, is never ended: where none has left, the new one goes beside them. A press of 6 s
   reaches three tries of a way that never answers (0, 2.3 and 4.9 s); one that asks first, of 10 s, a fourth. A fresh dial
   by a key (over the local network, through Muon3D, over Bluetooth, to an address only now listed) goes one at a time, with
   its own limits for the whole press; the stop's own connection and the page's stay one send each (KAN-14639).
   Every timer that can send, and what holds it back:
   - A way's next try (`go`, 300 ms doubling to 1.2 s): the press's end, this printer's proven stop, its own answer that
     ends it, another printer saved here at that address (asking on where it is this printer's own), a refusal there until
     somebody names itself (`refusedThere`), the person's word that this is not a given printer, and for at most `HOLD_MS`
     an open question of who took a stop. Before a send it looks at all of these again.
   - The try beside an unanswered send (`ANSWER_WITHIN_MS`): the same, and the three-at-once bound above.
   - Asking on at its own address (`backThere`): only the press's end; it waits its usual time where the answer holds it.
   - The first send of every way (`otherWays`, at once): nothing, except a key the person said no to, or a "not this
     printer" answer at that address.
   - The page's connection made again (`look`, every 100 ms): the press's end, this printer's stop, a connection already
     used or left, and a printer saved here as another one named at that address (`heldThere`).
   - An id learned during the press (`look`, `onceLearned`): only the press's end; it opens that printer's own ways.
   - A dropped kept key's ways sent on (`drop`): the press's end.
   - The local network's dials (`STOP_DIAL_GAPS_MS`, 0.5, 1 and 2 s): the way's own limits for the press, a key the printer
     did not know at that address (`notKnown`, the ordinary path), and an address where its dial met another printer.
   - A silent own address that may go unheard (`atOtherAddress`, up to `WHO_MS` after the press): a printer saved here as
     another one met there by a key's dial and named at the address (`metAnother`).
   - The stop's own connection started over after hanging (`HANGS_AFTER_MS`, 1 s): only the press's end; it sends nothing
     itself, its press's one stop goes over it.
6. **No late loading for connecting.** What a way needs is loaded with the app, so it works with no internet and does
   not wait for a download at the moment of the press.
7. **A way that cannot work says so.** The page gives the reason it knows, never a guess, and offers what does work.
   Where it is a fact that nothing from this page can reach a printer (an https page with no local network access, no secure
   name or one that has not answered in this session, no cloud, Bluetooth, held or other way), the line beside its stop says so
   before a press, and a press says from the start that it did not reach it (KAN-14730, `noWay` in `stop-ways.ts`). In doubt
   nothing is said. "Did NOT reach" holds only while true: once a try is answered, or leaves over an open connection or a way
   found since, the ordinary words apply. With a sign-in kept here and not refused, or a console that has not answered that there is none since the last
   change of network, it is in doubt. In a menu the line's room is decided as the menu opens and kept until it closes,
   and on a printer's page it is kept once taken: no row moves under a finger. Words only: what a press sends, and when, is the same. A failure is in doubt again after a change of network,
   when a list shows the printer anew, or when anything answers by its id.
   A stop is said to be sent to an address only where it was answered or went over an open connection, or, at a plain
   address, somebody there named itself; otherwise it is not confirmed yet (`sentUnheard` in `emergency-stop.ts`).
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
    A later search that runs, waits or is ended early changes the words only: what the first one has put together is not
    taken apart again, or those printers would be drawn anew under an open menu (KAN-14142).
13. **The page does not leave by itself while a stop is on its way.** A reload or a sign-out that loads the page waits
    for the stop's answer (KAN-13866, KAN-13825).
14. **Where the person went, they stay.** "All printers" pressed while a printer is opening is not undone when the
    opening finishes (KAN-13863).
15. **A proven numeric address wins.** Where a printer's identity is known, a numeric address that proves it is taken
    over its `.local` name. The name finds the printer and is never waited for alone (KAN-13896).
16. **After a drop, the address says first who is there.** A printer that moved is looked for by its name, without
    taking over from anything the person is doing (KAN-13896).
17. **The stop keeps every way**, the name kept beside a numeric address included (KAN-13896).
18. **Opening and pressing always find a free connection.** A browser has one total of connections for all its tabs, and an
    address that never answers keeps two of them for a minute or two, whatever the page does. The search therefore holds
    at most 48 for each origin, those left from before a reload included: three printer pages hold 144 of at least 256.
    The stop's own sockets come on top, at most four to other addresses at once beside the one to the printer itself
    (KAN-14154): 48 held by the searches of an origin, and five of the stop's. WebSockets have a total of their own in Chromium.
    An ask is booked before it is sent, and two tabs that book in the same moment look again: the older one stays.
    It ends when an opening or a press begins or the connection is lost, and it says how far it is (KAN-14142,
    `src/services/muon-cloud/ask-budget.ts`).
19. **A page a printer serves asks that printer who else is there.** It hears the others announce themselves. Where it keeps
    a list, a search that starts by itself asks the known and the listed printers and nobody else; whole networks are gone
    through only when a person presses for it. Such a search counts as through only with a list read in that very search. An entry of the list is a place to ask, never a proof of who is there, and
    an empty list is no proof that there are no others: the page says "Not found here" and what was asked, with "Search the
    whole network" beside it. The printers a person has saved are asked before the listed ones, which have a share of their
    own, so a wrong list keeps nobody from their own printer (KAN-14152).
20. **A page that lost its printer goes by what the search has heard since.** `BluetoothFallbackBanner` asks
    `discoverPrinters` at the loss and then every 30 s, and opens the printer anew only where it has answered, under its own
    id, after the loss. That it was seen there before says nothing: it may be restarting. So while the open printer is away
    only strangers may wait (whole networks, printers another one lists). The open printer is still asked for, at every
    address and name it is known by, and leaves `discoveryState.found` when it is silent. Whoever makes a search wait, or
    keeps what it found, looks at that banner first. A page the printer serves knows its id and name from the search alone:
    both are kept when `found` lets go of it, or nobody would look for it any more. At the address the page still tries, its
    own reconnecting gets five seconds from the first answer, and then another way is taken, never the same one anew:
    opening would take what has been typed. While a restart or an install is waited for nothing is opened, for five minutes
    at the longest: after that the printer may be somewhere else. A stop ends the question that is out (KAN-14142).
    Opening anew puts the page together afresh. What a person has to know must outlast that: a shut down that waited for the
    printer to cool and was not sent is said again on its System page (`keepUnsent`).

    Known, on a printer's own page: where that printer keeps no list (an image from before 21 September 2026), or a person
    presses for the whole network, a search over silent addresses takes many minutes. These are not new faults. Until it
    is through, the question about a printer with a new key comes later, and so does joining an old entry with a new one; a
    saved printer that does not answer says "Looking for it on this network…"; pressing Search again waits; "Don't see your
    printer?" stays at searching; the Wi-Fi name in the header is not read again. A search that was ended is not taken up
    by itself. A printer saved by its name that was off can take about four minutes to show as there. Opening it waits for
    none of this.

21. **Auto keeps a working connection until the preferred way has proved itself.** Three local losses in 45 s
    can no longer keep renewing the 15 s grace (KAN-14566). Brief retries keep the shared countdown from
    KAN-14549. A stable 15 s, a network return or a gap in the clock starts a fresh window. The page searches
    at the first loss and at most every 30 s once the losses repeat. Only browsers reporting the exact
    `Chromium` brand in User-Agent Client Hints may try a LAN socket beside a working connection.
    There, a separate socket must answer `server.info` twice, 12 s apart, at a printer that answered with
    its own key. The normal opener checks identity again. Elsewhere, including when hints are missing,
    discovery continues and the person can choose Connect locally. Auto can open LAN once the session drops.
    A failed way waits 30 s, doubling up to ten minutes with a little
    spread, independently of which way worked in between (KAN-14567). The page's own reconnect and the short
    recovery cap still apply when it is down. A chosen way starts immediately. Try again clears this printer's
    waits. None of these waits applies to a stop, and the probe never carries one.

22. **KAN-15312.** Auto pauses its periodic search on `/setup` and `/printers/new/<id>` in this tab and resumes on the next tick after leaving. A Bluetooth set-up window over another page leaves the search running.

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

## Saved links and first setup (KAN-14760)

A saved printer's page asks for the nearby list after first paint if nobody has started that read.
A usable name or pinned WebTransport route can arrive before the second network answer. Check the
saved endpoint, the current page and any work in progress before taking a late route. A failed
lookup leaves reachability unknown. Explicit reads stay independent.

On Home, a missing account link alone says nothing about setup. Use the identity's setup state.
Automatic checks require local permission already granted. The hosted setup link opens the finder
on request. Its QR hint only filters candidates. Even one match waits for a press showing the name and
last four characters of its ID. Check the whole endpoint ID and origin again, then hand over to
`/printers/new/<four characters>`. The finder sends no set-up request. A printer heard over Bluetooth
opens the Bluetooth sheet instead, where the characters are compared. The printer's own setup page stays local.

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
- `e2e/closed.ts`: the proxy where nobody listens. Every config of the browser tests has it, so a test reaches this computer
  and nothing else, by a request or a WebSocket. A test that names an address answers for it itself, over both.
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

- KAN-13772, Firefox and WebKit beside Chromium: `.github/workflows/connections.yml` gives a browser's job twenty minutes instead of ten, and `e2e/playwright.connections.config.ts` its tests fifteen, because Firefox needs longer; no test is left out and none may fail. The job starts the browser once before the tests (KAN-13784). In a browser that can't ask for the local network the tests now read what a person sees there (“This browser can't check”, the other ways, and that no request goes to a plain address) instead of waiting for a question that never comes; where the browser can ask, they are as before.
- KAN-14819, the web app is called Print now: three tests read the new name in the same sentences, nothing else changed. `nearby-only-reload.spec.ts`, “KAN-14760: its page opened directly and nothing can leave: a press never says Stopped, and says what to do”; `SamePrinterQuestion.spec.ts`, “names both, and changes nothing before the press”; `SignedOut.spec.ts`, “has the public product list, home route and the existing sign-in action in one header”.
- KAN-15128 `found-14760.spec.ts`, “KAN-14760: just the new printer offers setup and its card starts that printer” and the same page at 390 and 1280 px: the set-up's first page is one picture with one question now, so the test waits for that page (`new-printer-intro`) instead of the former list of rows. Which printer is offered, and which one its card starts, is checked as before.
- KAN-15128 `bluetooth-signed-out.spec.ts`, “Grid shows Ready and the Bluetooth tooltip and starts Wi-Fi setup for a new printer” and “a printer that has never been set up opens the Bluetooth sheet and its code check, signed out”, now named “a printer that has never been set up opens Bluetooth set-up and its code check, signed out”: set-up over Bluetooth has its own full page instead of the sheet. The test reads the same comparison there (all eight characters, in their order), the new sentence above it, and the steps by name (Yours, Wi-Fi) instead of “Step 1 of 3”. What is sent over Bluetooth, and that nothing goes on before the characters are confirmed, is checked as before.
- KAN-14952, `PrintersParts.spec.ts`, "offers Set it up for a printer that is new, and nothing for one with no action" is
  renamed "offers its set-up for a printer that is new, and nothing else beside it; nothing for one with no action" and is
  stricter: for cards and for the list it still finds the set-up button, now also checks its words ("Set up Wi-Fi" on a
  card, "Set it up" in the list) and that it is the only button. The words differ because a card names what its set-up
  starts with.
- KAN-14952 (with KAN-4828), `PrintersParts.spec.ts`, "offers Connect over Bluetooth, not Set it up, for a chooser pick
  with no advertisement (KAN-4828)" keeps its old line (no "Set it up") and adds one (no "Set up"), for cards and for the
  list, as the card's words are now "Set up".
- KAN-14952 (with KAN-14760), `found-14760.spec.ts`, "KAN-14760: just the new printer offers setup and its card starts
  that printer": the card's set-up now opens the set-up page of that printer with its full id along
  (`/printers/new/cdcd?p=<full id>`), where it opened `/printers/new/cdcd` alone. After the press the set-up page may READ
  the chosen printer's state; `written()` lets through only a GET to exactly that one address and its preflight when the
  preflight asks for GET (the preflight's access-control-request-method is recorded; one that asks for another method, or
  names none, is counted as a write). There is no other set-up request, so no set-up write leaves, also where a write would
  be stopped at its preflight. Only /server/muon/setup on the two printer addresses is recorded, as before. Before the
  press no set-up request is made at all, as before.
- KAN-14952 (with KAN-14760), `SetupFind-14760.spec.ts`, "KAN-14760: Set up here preserves the link and only the finding
  page hands over the one verified printer": the hand-over now carries the chosen printer's full id
  (`{ path: '/printers/new/1a2b', query: { p: <full id> } }` where it was the path alone), and the case also checks that
  the printer is noted (address, four characters, full id) before the page opens, so its set-up page reaches that one
  printer and no other with the same four characters.

- KAN-14952, `found-14760.spec.ts`, the two cases that hand over: the finder now carries the full id in the address.
  Before the press no set-up request leaves. After it the set-up page may read the chosen printer's state and writes
  nothing.

- KAN-14760, `nearby-only-reload.spec.ts`, allowed by h-cos: "KAN-14760: pressing a saved card opens its page with local access ${mode}"
  (the granted case) and "its page opened directly, the list of this network not read: no line says the printer cannot be
  reached, and a press sends the stop" now run in Chromium only, as only Chromium has a plain address from https. The skip
  has the words of the file's neighbours; the guard reads it as also naming "a printer with no certificate: its address only
  when the button is pressed", which is unchanged. In exchange a new case runs in every browser: the same page where
  nothing can leave answers a press with words that it is not confirmed or did not go out, the advice for the printer's
  own screen, and never "stopped".

- KAN-14760, `found-14760.spec.ts`, "just the new printer offers setup and its card starts that printer" and "Set up here
  waits for a named choice", allowed by h-cos: "the finder hands over, zero set-up requests from it". Both now end on
  `/printers/new/<four characters>` with no set-up request, where they expected setup requests to the secure name. The
  unit cases in `SetupFind-14760.spec.ts` follow; the unencrypted consent case goes, as the finder sends nothing.

- KAN-14952 (with KAN-14924), `bluetooth-signed-out.spec.ts`, "Grid shows Ready and the Bluetooth tooltip and starts Wi-Fi
  setup for a new printer" and "a printer that has never been set up opens the Bluetooth sheet and its code check, signed
  out": the sheet asks the person to look at the printer's screen where it said "Check the code". The code shown and every
  step of connecting are checked as before. Words only, ble-sas still checked; allowed by h-cos.

- “KAN-14760: Set up here finds the only new printer on a mixed network” now checks both widths, zero setup requests before choosing and the same verified target after the press. The directed card also waits for a named choice.
- “KAN-14835: a freshly listed printer with a silent secure name explains a power cycle” now tests the conditional wording at both widths and keeps the header stop and request checks. “KAN-14835: a saved link needs permission and a failure for its current name” requires uncertainty and rules out power advice without an idle reading.
- “KAN-14835: no online claim or last job from a stale or failed relay” now requires retention of the dated job without a running estimate. The failed read without any dated success still supplies no job. Neither counts as online.
- “KAN-14831: an unconfirmed listing is only in All and keeps its opening route” and “a saved Open printer with no id and the service listing it beside this browser are one row, on this network” now require Checking before an attempt. Separate checks require the failure words after silence.
- “KAN-14831: a matching route replaces uncertainty immediately, even after silence”, “shows it while the list is recent” and “comes back when the list is read again” now date the successful reply on the clock used by the listing. The new boundary cases also reject expired replies.
- “KAN-14831: all 21 languages carry the listing and opening words” requires a separate twelfth string for the idle-only instruction. KAN-14835 checks the four state words and age template in each language.
- “KAN-14831: an unsaved page helps from the first render through silence, until a way answers” requires Checking while the attempt is still pending and the named failure after a negative result. Wi-Fi instructions still appear immediately.
- KAN-14835 adds the Home card and quick-action tests to the connections suite. KAN-14831 adds the signed-out view tests. No browser, deadline or delivery requirement changed.

- KAN-14760 adds route, setup and installed-version tests to the suite and fault ledger.
  `found-14760.spec.ts` covers a mixed network, a directed link and update recovery. The saved-page
  cases in `nearby-only-reload.spec.ts` also check identity before a socket and instructions while
  the name is silent. Both files run in Chromium, WebKit and Firefox. The local forwarder sends
  Vite its own Host so Firefox can load the fixture. WebTransport with real pins still needs a printer.

- KAN-14760, `nearby-only-reload.spec.ts`, "its page opened directly, the list of this network not read: no line says
  the printer cannot be reached, and a press sends the stop". A saved page now asks once, so the test holds the answer
  through the press. It checks one request instead of zero, zero replies before and after delivery, and the same words,
  visible button and delivery with the original time limits.
- KAN-14760 adds `saved-nearby-14760.spec.ts` to `suite.json` and covers a saved card with and without local access in
  `printer-entries-plain-only.spec.ts` and `nearby-only-reload.spec.ts`. In `open-by-address.spec.ts`, "signed out, with
  a service that never answers: after a moment, not ten seconds" now holds both requests open to simulate that silence.
  The test also checks that the page asked once. The wait and its assertions are unchanged.

- KAN-14567 adds `beforeEach` to the Vitest import in `src/components/layout/__tests__/BluetoothFallbackBanner.spec.ts`.
  Its existing LAN upgrade cases now supply the Chromium hint. All assertions remain unchanged.

- KAN-14567 covers WebKit holding the stop's new socket behind a cancelled trial. In `auto-settles-14567.spec.ts`
  Chromium still exercises both short drops, cancellation and a half-open handshake. WebKit and Firefox
  require zero local dials while cloud stays live. All three check the stop's independent socket at the
  printer within the original two seconds, including during and after a manual local choice.
  For those browsers that cannot trial LAN, `after-a-move.spec.ts` drops cloud before Auto opens LAN,
  `card-connection-10439.spec.ts` chooses LAN before releasing it to Auto and `route-hold.spec.ts` checks
  that cloud stays up until a press. The drop, fallback and route assertions and time limits stand.

- KAN-14566 and KAN-14567 add `auto-14566-14567.spec.ts` and `auto-settles-14567.spec.ts` to `suite.json`.
  In `after-a-move.spec.ts` the printer now drops the page's first local socket after its token request.
  This keeps the drop just after activation for KAN-13917 and KAN-14549. The earlier read-only trial asks for
  no token. The original expectations and time limits stand.

- KAN-14730, `nearby-only-reload.spec.ts`, "on a narrow screen with a long name, on ${where}: …" no longer has "its page" among
  its places: that case loaded the printer's page directly, where the list of this network is not read, so no line stands.
  In its stead: "on a narrow screen with a long name, on its page reached from Home: the line is beside the stop, which keeps
  its place and size" (the same checks), and "its page opened directly, the list of this network not read: no line says the
  printer cannot be reached, and a press sends the stop". In "${view}: while a menu is open no row moves, …" the list view now
  has the printer saved, so that its menu has rows below the stop.
- KAN-14730, `stop-own-word.spec.ts`, "an \"ok\" at 5.9 s whose question names a printer saved here as another at 6.5 s,
  after the press: it is named, never \"Stopped\"" expected no name at 6.4 s. It is now "an \"ok\" at 5.9 s, the address
  naming a printer saved here as another to a try beside it: that one is named as soon as heard, never \"Stopped\"": the
  try sent beside the first asks who is there, and what it hears is said at once.
- KAN-14730, `stop-own-word.spec.ts`, "\"not this printer\": a retry whose question takes its time looks again before it
  sends, and another printer named there meanwhile gets nothing" expected one send. It is now "\"not this printer\": a retry
  whose question takes its time still sends that one try, though another printer is named there meanwhile", with two sends:
  as the live release, nothing is looked at again between the answer and the send; no try after that one.
- `stop-right-printer.spec.ts`, "another press is confirmed by another printer's id at its address: this press sends
  nothing more there, also once Hazel answers" expected no send to Hazel. The page's press is not confirmed there (two names
  that differ), and the live release sends to Hazel. It is now "another page's connection is pressed at the same address,
  and then the address %s", four cases that follow the live release: Hazel naming herself or a silent address gets the
  stop; Oak or nobody there, Hazel gets nothing.

- KAN-14730: tests added only. `stop-no-way.spec.ts` (new, listed in `suite.json`) and `nearby-only-reload.spec.ts`: where
  nothing from the page can reach a printer, what stands beside its stop and what a press says, with a long name on a narrow
  screen, with no row of an open menu moving, and the ordinary words once a try was answered or left; `stop-own-word.spec.ts`:
  a late "ok" with the address silent when asked once more stays "Stopped"; and where "sent to" an address would claim more than is known, "not confirmed yet" instead; the same sends either
  way.

- KAN-14639, `stop-table.spec.ts`, "${name}" in "so does one during which something happens, where every stop is silent",
  the row "another printer, known here, has the address from 250 ms on": the address gets its stop at 0 and 2300 ms,
  not at 4900. By then that printer has named itself there, so nothing goes: the same delay of one try as where every
  stop is lost (0 and 400).
- KAN-14639, `stop-right-printer.spec.ts`, the two tests of an id learned while the press lasts. In
  "another printer's id: that one is said to have stopped, and never the one that was pressed (KAN-14331)" the sends were
  'the door' and 'oak', and are now 'the door', 'oak', 'the door': the address's next try goes beside its unanswered send.
  "opens them once, and not after the press has ended" counts its sends the same way. The learned printer still gets one,
  and nothing goes once the press has ended.
- KAN-14639, `stop-own-word.spec.ts`, "a try goes at every usual time until the press ends ...": its way now says that
  each send has left, as only one that has is ended for a newer one. What is expected is unchanged.
- KAN-14639: a way to a saved or a newly listed address that asks it itself (`asksItself` in `stop-ways.ts`) now also has its next tries
  beside an unanswered send. `stop-table.spec.ts`, "a printer page not connected, with a saved address", is unchanged
  and holds it. Added to `stop-right-printer.spec.ts` for a newly listed address: "gets a try at 0, 2300 and 4900, while the
  ones before still wait" and "gets no more once a printer saved here as another names itself there".
- KAN-14631, `page-target.spec.ts`, "without a key, its address names ${named} now, and where it was there answers: %s", the
  rows "nothing", "another with a key", "another without one" and "two others", each with silent and with locked (eight
  cases): the stop now goes to the old address, where before nothing went. A forgotten entry without an id counts as a
  printer saved without one, and nothing heard before the press holds back its silent or locked address. Each case also
  holds that the notice is never "Stopped". In the table `goes.without` is now every answer but another printer's.
- KAN-14631, `page-target.spec.ts`, "${key} a key, forgotten and %s: only if it was the last to say who it is there":
  now named "${key} a key, forgotten and %s: ${forgotten}". Without a key (silent and locked) it reads "also where another
  was heard there last": after another printer was noted at the address the stop still goes there, where before nothing
  went, for the same reason. It is never "Stopped". With a key the name and what is expected are unchanged. Added
  beside them: "without a key, forgotten: one saved here as another printer names itself at the address during the
  press, and nothing is sent there".
- KAN-14639, `stop-lan.spec.ts`, "ends the session while the open connection, the address and the key ways go on, and loads no
  page": its address and its held session never answer, so with a send that has no answer for 2 s holding back none after
  it, both are tried again beside it. It expected one send to each; it now expects more than one, none of them ended, and
  the rest is unchanged. The fresh dials by key still go one at a time.

- KAN-14639, `stop-right-printer.spec.ts`, "opens that printer's own ways at once, beside the address, which gets no second stop":
  the address's stop was never answered there, so it held every try after it. Now the next try goes beside it after 2 s:
  "opens that printer's own ways at once, beside the address, whose unanswered stop is tried again beside it". The learned
  printer still gets its stop once.
- KAN-14639, `stop-table.spec.ts`, every row "where every stop is silent": the ways that try again now send at 0, 2300
  and 4900 ms (or 500, 2800 and 5400 for one opened at 500 ms) instead of once. The stop's own connection and the page's
  stay one send. No row sends less, or later, than before.

- KAN-14583, `page-target.spec.ts`, "with a key, its address names the same entry now, and where it was there answers: %s":
  for the row "another" the stop now goes to the entry's old address, where before nothing went. Only this entry is saved
  there, and the printer that answers has an id saved nowhere here: at the entry's own saved address that always gets the
  stop, as it may be this printer set up afresh (KAN-14344). In its table `goes.with` for "the same entry" is now all four
  answers, as `goes.without` already had it. The rows "nothing", "another with a key", "another without one" and "two
  others" are unchanged.
- KAN-14583, `stop-own-word.spec.ts`: three tests added for one fault. Once "Stopped" had ended the press, an earlier
  question's answer that named another printer at the address was noted nowhere, also in the second the address is asked
  once more, so "Stopped" stood. "taken back once: a notice that was closed after that does not come back" was red for it
  and is unchanged. Added: "the question once more gets no answer, and the one beside the stop names a printer saved here
  as another 300 ms after "Stopped": taken back", "a stop sent again is asked about by itself: its answer names a printer
  saved here as another in the second asked once more, which gets no answer: taken back", and, for a printer saved without
  an id, "a stop sent again is asked about by itself, and another real name answers in the second asked once more: taken
  back".
- KAN-14583, `stop-own-connection.spec.ts`, "one that answers there %s, while the old id is still listed: nothing goes
  there, as before": three of its four rows, by another name, by no name and by a name every printer has, held the old
  rule. Being listed, or online in the account, proves nothing in a press: at the card's own saved address an id saved
  nowhere here gets the stop, whatever name it gives. They are now "an id saved nowhere answers there %s, pressed from %s,
  while the old id is still listed: the stop goes there by both ways, never "Stopped"", from its card and from its page
  that is not connected. By another name the notice says that a different printer is at Hazel's address; by no name or a
  default one it says plainly that the stop is not confirmed. The fourth row, an id that is known here, stays in the old
  test unchanged: that printer gets nothing.
- KAN-14631, `stop-ways.spec.ts`, "a key the printer does not know is dialled again only after 10 s, over all presses":
  that wait no longer outlives its press. Now "a key the printer does not know holds that way back for the rest of its
  press only: the next press dials it afresh".
- KAN-14631, `stop-lan.spec.ts`, "a refusal that names an unknown key holds only the ordinary path, at that address, for 10 s":
  that wait no longer outlives its press, so the next press dials the ordinary path afresh. Now "a refusal that names an
  unknown key holds only the ordinary path, at that address, for the rest of that press: the next press dials it afresh".
- KAN-14631, `stop-lan.spec.ts`, "where the dial meets another printer, that address is not dialled again (KAN-14048)":
  a dial that met a printer which does not say who it is no longer holds back the plain stop there. Split in two: "where
  the dial meets a printer that does not say who it is, that address is not dialled again, and the plain stop still goes
  there", and "where the dial meets a printer saved here as another one, named at that address: no plain stop goes there".

- KAN-14583, `new-identity-13215.spec.ts`, "Hazel is online in the account and a stranger has her old address: her card's stop never goes to the stranger":
  split in two. Being online in the account proves nothing in a press: an id saved nowhere here that answers at the card's
  saved address now gets the stop, whatever name it gives, is never "Stopped", and by another name the notice says that a
  different printer is at the card's address. That is now "Hazel is only online in the account, and an id saved nowhere
  answers at her saved address under another name: her card's stop goes there, never "Stopped"". The other half, where the
  printer has proved itself by its own key first and that address gets nothing, is a unit test, "this printer has proved
  itself by its own key first: an id saved nowhere at its saved address gets nothing" in `stop-right-printer.spec.ts`.
- KAN-14583, `stop-right-printer.spec.ts`, "a printer that is %s was not installed afresh: a stranger at its old address gets nothing":
  for the same reason it now gets the stop: "a printer that is %s, with no word from its own key yet: an id saved nowhere at
  its saved address gets the stop under another name, never "Stopped"".
- KAN-14583, `new-identity-13215.spec.ts`, "set up afresh, from its own page that is not connected: the stop goes to its saved
  address (KAN-14344)": unchanged. Its line `expect(sent).toEqual({ request: [], socket: [] })` is still there; the same
  line in the Hazel test above was the one taken out, and the guard counts the two as one.
- KAN-14583, `new-identity-13215.spec.ts`, "installed afresh: the page works, a stop goes out at once, and the words are true"
  and "installed afresh while its page is open: the page connects again by itself and works on": an id saved nowhere here
  under another name than the printer's own is no longer said to be "a new identity". The notice says "Boxwood: not
  confirmed." and "A different printer is at Boxwood's address. Stop it on the printer's screen, or unplug it." By the
  printer's own saved name, or the last one it gave itself, it still says it may have been set up afresh.

- KAN-14344, `stop-proof.spec.ts`, "an id it already had at the press does": an id that is only what the address said of itself
  proves nothing, whether it was heard before the press or during it. The stop still goes by it at once. A printer's own id proves
  as before, and has a test of its own.
- KAN-14344, `new-identity-13215.spec.ts`, "installed afresh, from its saved card on the printers page: the stop goes out, and the
  words are the same": the stop goes out as before. The printer there calls itself by the saved one's own name, so the notice says
  first what to do now, and that it may have been set up afresh.
- KAN-14344, `new-identity-13215.spec.ts`, "two printers name themselves at Hazel's address, ${how}: never "Stopped" (KAN-14154)":
  "Another printer answered at its address too." now stands only beside a "Stopped". Here it is "A different printer is at Hazel's
  address."
- KAN-14331, `stop-right-printer.spec.ts`, "opens that printer's own ways at once, beside the address, which gets no second stop":
  the printer whose id was learned during the press still gets the stop by its own key, and it is said to have stopped. Only an
  id the press had confirms the one that was pressed, so that one is "not confirmed", and a second test holds the same for another
  printer's id. (The guard names "on the page of a printer that is still opening, the stop is for that printer, not the one
  Control is still on", which has the same line and is as it was.)
- KAN-14331, `stop-right-printer.spec.ts`, "with no id, a damaged saved entry with %s costs no stop over the socket", "with no id,
  a damaged entry at the address itself costs no stop over the socket" and "no id, the same name: stopped, as usual": the stop goes
  over the connection as before. The id that answers is held by another saved entry, so nobody can say that it is the one that was
  pressed, and it is not called stopped. The names say so now.
- KAN-14331, `stop-right-printer.spec.ts`, "is judged afresh by a new press": it is, and the test now also counts what the press
  before it sends. That one has heard two printers at its address, so another press's word does not settle it, and it goes on
  trying until its time is over: six more requests, all to its own address. The new name says why.
- KAN-14331, `stop-right-printer.spec.ts`: in the tests of a printer saved without an id that is confirmed over the open connection,
  the printer now calls itself by the name it is saved under. What they check is as it was; another name has tests of its own.
- KAN-14331, `new-identity-13215.spec.ts`, "two printers name themselves at Hazel's address, ${how}: never "Stopped" (KAN-14154)":
  never "Stopped", as before. The notice now has a sentence of its own for a printer nobody here knows, "Another printer answered at
  its address too. Hazel: not confirmed.", so the test takes "not confirmed" in either spelling and asks for that sentence as well.
- KAN-14331, `identity-check.spec.ts`, "cannot tell when nothing is known of either side, and never calls that a mismatch": still
  "unknown", and the name that came without an id is kept beside it, because it can say who a printer is not.
- KAN-14142, `ask-budget-14142.spec.ts`, "KAN-14142: one that starts by itself waits until the open printer is connected; a
  person's own press does not": while that printer is away the printers a person has saved are asked now, the open one
  among them, and nobody else. The test expected that nobody is asked at all, and that was the fault.
- KAN-14142, `printer-switch-reconnecting.spec.ts`, `connect-local-switch.spec.ts`, `wrong-printer-at-address-9809.spec.ts` and
  the tests with `reachOnLan`: they end a search that is running (`abortSweep`) before they set what it found. They waited up
  to 30 s for its end, and over a home network that says nothing it takes minutes. What they check is as it was.
- KAN-14152, `ask-budget-14142.spec.ts`: the share of one origin goes from 64 to 48, as nobody waits for a search of whole
  networks any more. "KAN-14142: is never more than 64 in a network where nobody answers, with the printers asked again
  beside it" is now "... never more than its share ..." and holds the lower number, and so do
  "KAN-14142: counts what the page before a reload left, and what another tab holds",
  "KAN-14142: leaves room in the smallest total for pages of three origins" (112 left of 256, not 64),
  "KAN-14142: two different callers in the same moment share what is left" and
  "KAN-14142: a whole search that starts with a nearly full count stays within it" (32 for whole networks, not 48). They
  start with fewer asks left over, so that there is still room to test. In
  "KAN-14142: the addresses next to the page's own printer are asked first" the first turn is 16 addresses, not 24.
  `sweep-bound.spec.ts` looks a second earlier into the first range, while its probes are still out.
- KAN-14152, `ask-budget-14142.spec.ts`, "KAN-14142: a search that could not ask a known printer was not through": what is
  said then is more exact now, "One printer known here could not be asked yet."
- KAN-14154, `stop-proof.spec.ts`, "the stop goes at once, and is confirmed once the address says it is the printer whose id
  came": an id that is only learned during the press may have come from that very address, so it proves nothing any more. The
  test now expects "not confirmed", and one beside it holds that an id known at the press still proves.
- KAN-14192, `stop-right-printer.spec.ts`, "and stopped once it says who it is within the press" and "the connection comes back
  and Hazel stops on it: Workshop is not called stopped until Oak has stopped too": a printer saved without an identity, whose
  connection is made again during the press, is "Stopped" only by the very name it is saved under. The old connection may have
  been gone for hours, and another printer have the address by now. Both tests hold that name, and the other case beside it.
- KAN-14154: every browser test config has the proxy of `e2e/closed.ts`, so no test reaches anything but this computer.
- KAN-14154, KAN-13784: in every browser test the addresses of home networks say nothing by default (`homeNetwork` in
  `e2e/fixtures.ts`), as where nobody holds them. The proxy refuses them at once, and the page takes a refusal for an
  answer: it searched every home network in seconds, over the addresses of the tests' own printers. That is why
  `stop-locked-12749.spec.ts` and `stop-menu-12956.spec.ts` were red. A test with a network of its own says `own`.
- KAN-14154, `new-identity-13215.spec.ts`, "installed afresh, from its card on the printers page: the stop goes out, and the
  words are the same": the printer found at the saved one's address has a card of the same name, and the test pressed whichever
  came first. It is two tests now, one for each card, named by its section, and the saved one's holds what was expected.
- KAN-14154, `new-identity-13215.spec.ts`, "Hazel is online in the account and a stranger has her old address: her card's stop
  never goes to the stranger": the printer at that address now answers over its socket as well, and nothing may reach it that way
  either.
- KAN-14142, `sweep-bound.spec.ts`: over a network where nobody answers the search now takes minutes, because it holds a
  limited number of connections. Four tests waited for its end and now look at it after a fixed time: "never has more than
  16 probes in flight, over a whole range of silent addresses" (more than 200 addresses instead of 400), "aborts a hung
  range probe at 1.5 s, and a hung saved printer at 3 s", "probes every saved printer before the first address of the
  range" and "a second search aborts the first one's probes at once" (the second search is still running, and is ended).
- KAN-14142, `one-row-per-printer-5989.spec.ts`, "a printer with a new key is one card that asks: ${answer} makes it ${rows},
  after a reload too": what is expected is the same. The question comes once the network has been searched to its end,
  because asked earlier it could join two printers that both exist. Over silent addresses that end is now many minutes
  away, so the test's network refuses at once, from a fake, and no longer depends on the network it runs in.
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
- First version. No test is left out of a browser beforehand: what is red in one is listed on its ticket.
- First version names one test unsteady: the stop on a locked printer's card (KAN-13784), until 2027-01-02.
- KAN-13784: no test is named unsteady any more. The stop on a locked printer's card passed 20 times in Chromium and
  20 times in WebKit, so it counts again. The last red on GitHub was WebKit not starting (a system library was missing):
  the browser job now starts the browser once before the tests and installs the libraries again if it does not start.

## Reachability of listed printers (KAN-14831)

The service can see two different networks behind one internet connection. Its list supplies candidates for opening
and for the emergency stop. The list alone never proves that a printer is ready or even reachable. A local identity
reply establishes presence. Only a status reading establishes the job state. A timeout, refusal or another printer's
reply cannot distinguish a separate hotspot from devices kept apart on one network. The page gives Wi-Fi and linking
steps while the normal secure attempts continue. Plain access still requires the existing consent.

The following expectations now distinguish the list from a reply, with no change to deadlines or delivery tests.

- KAN-14831 “says On this network for an account printer the service finds beside this browser” checks Connecting before the local answer and local presence after it.
- KAN-14831 “a saved Open printer with no id and the service listing it beside this browser are one row, on this network” checks the same single joined identity and its unconfirmed state.
- KAN-14831 “shows it while the list is recent” checks both an unanswered listing and an identity reply.
- KAN-14831 “comes back when the list is read again” requires fresh evidence before restoring local presence.
- KAN-14831 “offers both nearby routes and keeps discovered printers reachable” retains both actions for all three account states. Only Bluetooth has answered.
- KAN-14831 “a saved printer the service finds beside this browser” and “recognises independent evidence” check the same local route before and after an identity reply.

## KAN-14835 · A printer moved to another Wi-Fi network

- KAN-14835 keeps “the relay starts after the head start, and no plain request is made” as it was. “KAN-14835: an online Auto route starts after the head start of a silent name, sooner the second time” holds the two waits, 700 and 250 ms.
- KAN-14835 extends “KAN-14831: all 21 languages carry the listing and opening words” to require two more distinct translations.
- KAN-14835 extends “KAN-14760: an affected installed version cannot start a queued update” with earlier builds and the last second before the fix. An explicit exception belongs to one build pair.
- KAN-14835 registers address-check.spec.ts in suite.json. The console enforces the shared rate limit. Control asks only for the open printer with a working relay after the matching secure name fails.
- The stop keeps every route during the check and DNS wait. A press and its final identity check hold off the address check, which is new. When Auto changes over is not changed by them: a running stop holds every change of way, as before. The browser restrictions in KAN-14567 still apply.
- “KAN-14835: quick Start opens files when %s” no longer covers 'new' (KAN-14952, allowed by h-cos: a printer not set up offers Set up, not Start).

## KAN-14760 · When Control connects, falls back and holds a way is as before

What a page shows of a printer follows the evidence. What it does to reach it does not change with that. The first version of
KAN-14835 changed four things there, each now as it was:

- Auto stayed on the way it had for as long as a print ran, and for 11 s after a press on the stop. A print runs in the printer:
  no connection carries it. A page opened during a print stayed on the internet, or on Bluetooth, for hours.
- The relay went ahead of the secure name, however fast that answered. Every linked printer in the same room was opened over the
  internet. In Safari and Firefox, where Auto makes no trial beside a working way (KAN-14567), it stayed there.
- A lost local connection was given up at the first relay reading, without its 15 s.
- An account printer the console had lost, heard over Bluetooth, was not opened over Bluetooth first when its card said more.

The one new hold in Auto is the minute after an address check, in which the name still has the old address, and only while the
relay carries the page.

- KAN-14760 “KAN-14835: Auto defers a live upgrade while %s” becomes “KAN-14760: Auto makes a live upgrade while %s at the usual time”, with an idle printer beside the printing and the paused one.
- KAN-14760 “KAN-14835: a %s during the named trial keeps its cloud socket” is about an upload and a stop. A print has its own test, “KAN-14760: a print begun during the trial does not keep the page on the relay”.
- KAN-14760 “KAN-14835: a silent stop socket reconnects to the relay, and the next trial costs it nothing” names the time of the next trial. “KAN-14760: no trial starts beside a stop that is still being sent, and one starts once it has ended” holds what protects the press.
- KAN-14760 “KAN-14835: a dropped name and a %s answer on the open page” requires the grace after each of the three answers, and the return of the local socket in it.
- KAN-14760 “KAN-14835: an outstanding name probe on the relay does not hold the trial up” replaces “KAN-14835: no parallel trial during an outstanding name probe on the relay”.
- KAN-14760 takes out “KAN-14835: the deferred pinned route is tried once when the relay cannot carry the printer”. The pinned address is tried beside the name again, before the relay, by the tests above it in `wt-open-paths.spec.ts`.
- KAN-14760 “KAN-14835: keeps the last job in filters and dates it on every row when %s” takes a printer that is called Offline out of Online again, as KAN-12453 wants it. It stays under Printing and among the running prints.
- KAN-14760 “a permission refusal never moves the chosen route” waits for the page's own first look at the update status before it counts the refusals. The numbers it expects stay.
- KAN-14831 “KAN-13413: a printer that can't be reached here is said to be that, with Bluetooth and no "Connect anyway"” expects “Maple can't be reached from here.” The service lists the printer behind the same internet connection. That does not put it on this network, and the words come only after a real try. Its other expectations and its time limit stay.

## KAN-14760 · Listing checks and the last printer reading

- KAN-14831 “KAN-14831: an unsaved page helps from the first render through silence, until a way answers” requires “Not checked yet” before the first attempt.
- KAN-14831 “KAN-14831: signed out HTTPS shows Checking without trying the listing” now checks the untried label and keeps the assertion that no request went out.
- KAN-14831 “KAN-14831: an unconfirmed listing is only in All and keeps its opening route” checks the untried wording on both rows, including while opening.
- KAN-14831 “KAN-14831: a matching route replaces uncertainty immediately, even after silence” checks a running attempt. In “KAN-14831: Only a failed check turns Checking into Not reachable from here”, both an untried route and a missing route now say “Not checked yet”.
- KAN-14831 “a saved Open printer with no id and the service listing it beside this browser are one row, on this network” retains one row and checks the untried label.
- KAN-14831 “KAN-14831: all 21 languages carry the listing and opening words” requires a thirteenth distinct word for an untried listing.
- KAN-14835 “KAN-14835: no online claim from stale or failed relay, only dated jobs” keeps the printer in the Online filter with its age and muted tone. “KAN-14835: keeps the dated %s reading at the relay boundary” also retains Online membership and the menu after 30 seconds.
- KAN-14835 “KAN-14835: a failed poll retains the last successful %s observation” checks state, percentage and age together with Offline.
- KAN-14835 “goes online, offline, online again: the card and the offline count agree each time” now checks the dated idle reading alongside Offline. Both count assertions remain.

## KAN-15128 · The words after a stop name the power switch

Some printers show a stop on their own screen only during a print, others always. The sentences that send somebody to the
printer now say "use the stop on its own screen if it shows one, or switch it off at the power". What each of these tests
does and asks is as before; only the sentence it expects changed.

- KAN-15128 “its page says so beside the stop, and a press says at once that it did not reach”
- KAN-15128 “KAN-14760: its page opened directly and nothing can leave: a press never says Stopped, and says what to do”
- KAN-15128 “another printer known here has the address: the connection ends, the page says which one, and a stop does not go there”
- KAN-15128 “set up afresh while the page was open, which still has it under its old identity: its card's stop goes to it (KAN-14344)”
- KAN-15128 “set up afresh, from its own page that is not connected: the stop goes to its saved address (KAN-14344)”
- KAN-15128 “Hazel is only online in the account, and an id saved nowhere answers at her saved address under another name: her card's stop goes there, never "Stopped"”
- KAN-15128 “the other way keeps running and its answer counts (%s)”
- KAN-15128 “stands where nothing can reach the printer, goes while the notice speaks of it, and goes when a way exists”
- KAN-15128 “%s: the stop goes there by both ways, and it is not called stopped”

## KAN-13103 · The page behind the code on the printer's screen

`/setup`, `/setup/find` and `/new` are one page now. It offers the app and "Set up in this browser" and asks nobody
anything before that press. Then it goes to Bluetooth where the browser has it, and else to the printer's own Wi-Fi, with
the printer beside it when it answers on this network. What the finder promised stays: no set-up request leaves it, the
person presses before it hands over, and the full id is asked for again after the press. The cases keep their names.

- KAN-13103 “src/views/__tests__/SetupFind-14760.spec.ts” only imports one name more from vitest in the line the guard reads.
- KAN-13103 `SetupFind-14760.spec.ts`, “KAN-14760: Set up here preserves the link and only the finding page hands over the one verified printer”: the door is the button "Set up in this browser" on the same page; before it nothing is looked for. The hand-over, the note before it and the full id are as before.
- KAN-13103 `SetupFind-14760.spec.ts`, “KAN-14760: the finder hands over, and no set-up request ever leaves it (%s)”: as before, after the press on "Set up in this browser".
- KAN-13103 `SetupFind-14760.spec.ts`, “KAN-14760: a printer that names no set-up page is set up on its own Wi-Fi”: there is no button for it, and the steps to its own Wi-Fi are on the page.
- KAN-13103 `SetupFind-14760.spec.ts`, “KAN-14760: a malformed suffix cannot start the only other printer”: the page works as without a code, so it does look. The only other printer is named on its own button and nothing starts without the press on it.
- KAN-13103 `SetupFind-14760.spec.ts`, “KAN-14760: names and suffixes precede setup for %i secure candidates”: one is named on its button, two are a list. The four characters are the ones the printer says, no longer the end of its id.
- KAN-13103 `SetupFind-14760.spec.ts`, “KAN-14760: a changed identity cannot inherit a press for the same name and origin”: also with other four characters; the sentence is "Couldn't reach the same printer. Try again."
- KAN-13103 `found-14760.spec.ts`, “KAN-14760: just the new printer offers setup and its card starts that printer”: one more press, "Set up in this browser", and the way on is "It's already on your network: go on", as the card chose the printer by its full id.
- KAN-13103 `found-14760.spec.ts`, “KAN-14760: Set up here waits for a named choice at ${width}”: the address stays `/setup`; the button names the printer.
- KAN-13103 `found-14760.spec.ts`, “KAN-14760: the QR link never starts setup on a mismatched printer”: waits for the printer's answer, then requires that nothing of it is offered or named. No set-up request, as before.
- KAN-13772 `directory-nearby.spec.ts`, “KAN-14760: a saved printer still says to open it while the browser has not been asked”: a browser that has no such permission (Safari, Firefox) can't open a plain address from this page, so the card says only that it can't check. With a secure address or the printer's own encrypted way it still says to open it, and where the browser can be asked nothing changed.
