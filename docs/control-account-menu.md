# Control account menu · KAN-12461

```text
Manage your MUON3D account
Share printers              [only with a printer of your own]
Settings                    ›
─────────────────────────────
Sign out
```

The account card identifies the session and opens profile and security.
Share printers opens the sharing centre: every printer you own with the
people, pending invites, link and requests to join of each (Let in, Refuse,
Remove, Cancel), one invite for the printers you tick (none ticked to start), and Change for one printer's full share sheet.
Hide it without an owned printer. Settings groups theme,
help, shortcuts and the less common option to sign out and forget this
device. Sign out stays one click away.

Products and permitted staff tools belong in the top-left selector.
Remote access duplicated printer Settings → People and access. Keep
printer-local login controls separate. Signed out, offer sign-in,
account creation and Settings.

## The product selector

One list for every Muon3D site: `src/services/suite/muon-products.json`
(change it here first, then copy it to the other repositories). Order:
Control, Library, Slicer, Design, Phone app, Store, then under a divider
the staff products: Admin (admins and moderators), Fleet and Observability
(admins). A product whose address is `null` is not shown: today that is
Phone app and Observability. In Control, Control and Slicer open in the
same tab and the others in a new one. Once Phone app has an address, it
shows a QR code on a computer and opens the store on a phone.
