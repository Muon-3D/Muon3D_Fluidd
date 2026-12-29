# Clips: how the live printer shows what changes

The 3D view draws two things. The **axes, the print and the temperatures** are live and come from the printer's reports. On top of
them lie the **clips**: the plate that comes off, the lever that opens, the ring where the nozzle touched the glass.

```
printer's status ─> state.ts machineState() ─> MachineState ─> ClipPlayer.set()
                                                                    │  every frame
live look (look-viewer.ts) ─────────────────────> ClipPlayer.frame(now, look) ─> Look ─> engine.ts draws it
```

| File | What it is |
|---|---|
| `state.ts` | `MachineState`: everything the printer says that can be shown, and `machineState()`, the one place it is read |
| `look.ts` | `Look`: everything a clip may change in the picture. Plain numbers |
| `play.ts` | `Clip` and the player |
| `plate.ts` | A whole clip, to copy |
| `index.ts` | The list of clips, in the order they are laid on the picture |
| `fold.ts` | The timetable for folding the spine down: what goes first |
| `examples.ts` | A short story for every state, for the preview, the tests and the pictures |
| `status-lights.ts` | What a real M1's two light strips show in those stories. Live they come from the printer's own report, and nothing of this is asked |

## Add one

1. Is what you need in `MachineState`? If not, add it there and read it in `machineState()`, with a test. Only what is reported:
   `'unknown'` when the printer can't say now, `'unsensed'` when it has no such sensor. Neither is ever turned into a guess.
2. Write `your-clip.ts`:

   ```ts
   export const lever: Clip<MachineState['lever'], { open: number }> = {
     name: 'lever',
     of: m => m.lever,
     // Where it stands once the state has settled. For 'unknown', `drawn` is where it is now: leave it there.
     rest: (lever, drawn) => ({ open: lever === 'open' ? 1 : lever === 'unknown' ? drawn?.open ?? 0 : 0 }),
     move: (from, to) => to === 'open' ? { name: 'open', ms: 700 } : { name: 'close', ms: 600 },
     show: ({ open }, look) => { look.leverOpen = open },
     word: lever => lever,
     say: lever => lever === 'open' ? 'The lever at the back is open.' : lever === 'closed' ? 'The lever at the back is closed.' : ''
   }
   ```

3. Put it into `CLIPS` in `index.ts`, and see it: `npm run dev`, then `/src/dev/m1-stage/index.html?play=lever`.
4. Test it like `__tests__/play.spec.ts` tests the plate: each state, `unknown`, cut short, less motion, its words.

## What the player does for you

- **The first state is simply there.** A page that opens on a printer without its plate plays nothing.
- **Cut short by a newer state**, a move turns round where it is, in the share of the time that is left. For that, make each value the
  way along one path (0 to 1) and shape the path in `show`, as the plate does. Then the way back is the same way.
- **Nothing is heard any more** (`heard` is false: no connection, or the firmware starts again): everything stays as it was heard last, only
  `activity` changes, and it makes the picture pale. No clip sees the change, so none says that something has cooled, stopped or been
  cleared. For the page and for tests every clip's word is `unknown` then. What has changed meanwhile plays once the printer is heard again.
- **A stop freezes the picture.** From the moment the printer says it has stopped, every move under way stays where it is, also one that still
  waits for its turn, and nothing goes on by itself; it goes on from there once the printer says itself that it runs again:
  not while it isn't heard (unplugged after the stop), nor while it is starting. Nothing may look as if the machine still moved.
- **Less motion** (`prefers-reduced-motion`, or the person's own setting): every change is there at once and `loop` isn't asked.
- **Nothing changes, nothing is drawn.** `moving` asks for up to 30 frames a second, `loop` alone for 20 (about 10 without a graphics chip).
- **It outlives the page.** The player belongs to the printer (`LiveSync.clips`), so going to another page and back repeats nothing.

**One thing after another**: a move may `wait`. It stands still so long first. `move`'s third argument has the machine as it was and is, and
`busy('spine')`, how much longer another clip is on its way. With `until` it waits for the printer to say something, with `most` no longer than so long. Folding the spine is made of that: each clip does its own part, and `fold.ts` says
when it begins. What the printer had already said to be gone takes no time; it isn't taken off twice.

Something that happens anew each time, like a touch, starts from a value of its own: `move: () => ({ name: 'touch', ms: 700, from: { ring: 0 } })`.
Something that goes on while a state lasts, like a turning fan, is `loop: (state, ms) => ({ turn: ms / 90 })`.

## Rules

- **Not known must never look or sound like off, empty, cold, clear or done.** That goes for one value alone that doesn't come (`'unknown'`):
  the drawing stays where it was, and something grey (`GREY` in `look.ts`) tells it from what is known, from the very start too. Its word is
  `unknown`. `say` says nothing on the way to it that sounds like news about the thing itself, and nothing on the way back that nobody saw happen.
- The axes aren't in `Look`, on purpose: no clip can move the head or the plate up and down. The nozzle never rises; the plate comes to it.
- **One exception, for homing alone** (`../../homing-glide.ts`, not a clip): while an axis looks for its end the printer has no place for it, and the
  numbers it reports only serve the search. So the head and the plate glide from where they are drawn to where that axis finds its end, wait there
  until it is done, and glide on to the place that is then reported. The ends, directions and speeds are the printer's own settings
  (`configfile.settings`), and the axis is the one seen moving to its end (the M1 takes Y before X); without them nothing moves. Given up: it stays where it is drawn. A stop
  freezes it. Meanwhile the page says of neither where it is. `__tests__/homing-glide.spec.ts` plays an M1's real reports through it.
- **While the resonance is tuned** (`resonance.ts`) the head is drawn at its place and trembles round it, larger and slower than it really does: the
  real way is under a tenth of a millimetre. It follows the frequency the printer writes and ends with it (`../../tuning-run.ts`).
- **A move sent from this page** (`../../ordered-move.ts`) is drawn from the order on; the reports then say how far behind it the printer is. Only the
  reports count again once the printer stops elsewhere, goes another way, doesn't begin, or is stopped.
- **The purge line** follows the desktop start moves in the file or the live extrusion reports (`../../live-sync.ts`). The camera
  in `purge.ts` looks towards the back corner for the desktop M1 profile and towards the lane for the browser slicer.
  The preview plays these as `purge` and `purge-lane`.
- **What is off lies beside the machine** (`plate.ts`, `connector.ts`; where: `../rig.ts`): the plate at its front right, turned over with the print on
  the glass if there is one, the hose with both its connectors at its left. The printer only reports the toolhead's end of the hose; the other is shown
  off with it. All of it stays in the picture, on a phone too (`../framing.ts`). They stay there while the printer says they are off, also on a page that opens then. The
  words say only that it is off: where it really lies nobody knows. Not known is never laid down.
- **A print falls off its plate as a body** (`../fall.ts`): worked out once, when it lets go, from its own lines, always the same way. The clip only
  says how long ago that was (`partFallen`). The plate is pulled out from under it, in the picture and in the sum alike (`pulled`).
- **The spool stands still on a slow computer** (`../spool-rest.ts`): where drawing it anew takes too long, the head and the print come first.
- **And one for the folded spine** (`aside.ts`): it lies where the toolhead and the plate's carriage else are, so they are at the side and at its end
  then; with the hose unplugged the toolhead lies against the spine (`flush.ts`), and is back at the side before that moves. After it is up again they stay there until the printer knows where they are, or homes them.
- `light(look, part, colour, amount)`: 0.2 to 0.5 is a glow along the part's outline, 1 drowns it. Red only for what needs a hand.
- Don't bounce, flash or cover the print. A move starts and ends softly by itself.
- `show` runs every frame: no reading of the page, no new objects by the hundred.
- Without a graphics chip everything that stands still is drawn once and kept. A `loop` on the head, the hose, the glass, a ring or the
  nozzle costs nothing extra. One that lights a standing part (spine, lever, base, bed, knob, screen, spool) has the whole picture drawn again
  for each step, so give such a loop few steps, or none.

## What is drawn

Everything in `Look`. Worth knowing:

- `hold` stops the axes and the print where they were drawn, and the breath of the heat; clips that are on their way still end, `loop`s don't go on.
  When it is let go, the head and the plate glide to where the printer says they are.
- `headFan` is an angle. That fan is drawn with what moves, so turning it never has the kept picture drawn again. (The one in the base lies under
  foam: nothing of it is seen, and `fans.ts` only has a word for it.) One turn of seven blades looks the same every 0.9 radians: at 20 frames a second a step over 0.4 a frame begins to look as if it ran backwards.
- The hose is clear, and its cable is always seen in it. `hoseFilled` is how far the filament has come through it, 1 up to the toolhead; `inkAt` is where a new
  colour is. `strandDoubt` draws the thread's way to the base in grey dashes: nobody can say. Then the hose has only its cable.
- `plugged` is the tiny lamp in the hose's connector: on only while that is known to be plugged in.
- **The belt isn't a clip** (`../belts.ts`). Each point of it keeps its own distance from where the toolhead holds it, so it runs exactly as far as the
  toolhead is drawn to go, and stands when the picture stands. Its three stories are in `examples.ts`: `belts-sideways`, `belts-back-and-forth`, `belts-round`.
- What is drawn by rule and not in the model file: `../fittings.ts` (nozzle, button, the hose's connectors, sockets), `../belts.ts`, `../plate-print.ts`.
  The openings in the toolhead's housing are one table there (`OPENINGS`), what stands in the base's opening another (`STANDS_IN`).
- `strand`, `strandDoubt`, `hoseFilled` and `tail` belong to `filament.ts`, `ink`, `inkBefore` and `inkAt` to whoever shows the colour. `ink` comes in as the colour the page
  knows (the record, else the print file's), a plain grey if there is none.
