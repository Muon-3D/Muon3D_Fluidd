# Control account menu · KAN-12461

```text
[the hanging contours]
[picture]  Name
           mail
           Manage account   ↗
─────────────────────────────
Share printers              [only with a printer of your own]
Settings                    ⌄
─────────────────────────────
Sign out
```

The account button at the right end of the header and its menu are the
same on every Muon3D site: `src/services/suite/account-menu.ts` (change it
here first, then copy it to the other repositories; their CI compares the
copies). A site gives it at most two rows of its own, and no other product:
those are in the product selector. A site may give the card its own picture
across the top; Control does. It draws itself in a shadow root, so
only the colour tokens and the font of a site reach it.

Share printers opens the sharing centre: every printer you own with the
people, pending invites, link and requests to join of each (Let in, Refuse,
Remove, Cancel), one invite for the printers you tick (none ticked to start), and Change for one printer's full share sheet.
Hide it without an owned printer. Settings unfolds theme,
help, shortcuts and the less common option to sign out and forget this
device. Sign out stays one click away; if it fails, the menu says that the
person is still signed in.

The account pages have the same menu with Open Control and Theme. Their
`/sign-out` page asks before it signs this browser out of every Muon3D site;
the accounts server's `GET /logout` leads there.

On a printer's own page the menu stays a different one, with the printer's
own login. Remote access duplicated printer Settings → People and access.
Signed out, offer sign-in, account creation and Settings.

## The product selector

One list for every Muon3D site: `src/services/suite/muon-products.json`
(change it here first, then copy it to the other repositories). Order:
Control, Library, Slicer, Design, Phone app, Store, then under a divider
the staff products: Admin (admins and moderators), Fleet and Observability
(admins). A product whose address is `null` is not shown: today that is
Phone app and Observability. In Control, Control and Slicer open in the
same tab and the others in a new one. Once Phone app has an address, it
shows a QR code on a computer and opens the store on a phone.
