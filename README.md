# KAN-9484 reset screens 2.22c / 2.22e / 2.22g / 2.22h (h-w-ctl-reset, 9-10 Dec 2026)

For Jack's sign-off. These were built from the written Frame B text only (design/kan-9369-frames, docs/design/KAN-9369-frames.html); no drawings exist. Files are named `<frame>-<desktop|phone>-<dark|light>.png`, each with the frame id and title above the page shot.

Data: the "was reset" notes come from the server PR (muon-link-cloud #246, KAN-9466): `GET /v1/printers` -> `resets`. Without that field no screen shows (fail closed).

| Frame | Screen | Frame B line it implements | Guesses made |
|---|---|---|---|
| 2.22c | The New row/card of a printer that was yours | "Reset, was yours: same card plus note 'This was {old name}. Reset {when}.' Shown only to last owner and members" | Built on the develop "New" row in the Printers found list (the v3 card is in open PR #675); shown there as one muted line under the row. "{when}" = "today, 14:20" / "yesterday, 14:20" / "on 8 Dec" (24 h clock, browser time zone). |
| 2.22e | Old saved card, "Was reset" | "Newt, pill Reset (grey), 'Reset on {date} . no longer in your account', action Forget (with Undo)" | Shown at the top of the Printers page as a stacked card (not in the grid, no Frame A page at /printers/newt). Forget waits 6 s with an Undo snackbar, then asks the console. Not shown while the printer is also a New printer (2.22c has it) or back in the account. Grey pill = existing "off" tone pill. |
| 2.22g | Set-up page banner | "This was Newt. It was reset today at 14:20, so its name, Wi-Fi and files were cleared. Only you and people it was shared with can see this." + "old name is not offered at Name it" | Banner sits between the title and "About 5 minutes". The printer is matched by the endpoint id it returns from /server/muon/identity; if it does not return one (hosted, old software) no banner shows. "Not offered" = the Name field starts empty if the printer's suggestion equals the old name. |
| 2.22h | Toast after set-up | "Once: 'Newt was reset and is now Heron' [Open]; the card keeps Newt's place and says 'was Newt' until next day" | Toast bottom-centre, 12 s, once per reset per browser (localStorage). "Open" opens the printer. "was Newt" is appended to the card line ("Ready · ... · was Newt") on the day this browser first saw the printer back, not after. The card keeping "Newt's old place and bench" is NOT built (no bench/place memory exists). The toast shows to the account that holds the note and now has the printer. |

Known limits: a reset and an unlink at the printer's own panel look the same to the cloud, so a note can also come from a panel unlink; 2.22c and 2.22g only show on an un-set-up printer, so that is harmless there. Copy is in `src/services/muon-setup/reset.ts` (English, not in en.yaml, to keep clear of the open PRs' en.yaml edits).

These are BUILD screenshots of the KAN-9466 client (Fluidd #733 at 02652163) with fake data. No storyboard images.
