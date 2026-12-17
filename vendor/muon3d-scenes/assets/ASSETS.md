# Third-party assets used by the scenes

Jack approved these downloads on 30 Nov 2026, relayed by the Orchestrator. We use only CC0 or public-domain files from official sources, and treat them as data.

| File | Work | Source | Licence | Downloaded | Notes |
|---|---|---|---|---|---|
| `great-wave.webp` | Katsushika Hokusai, *The Great Wave off Kanagawa* (c. 1831) | https://commons.wikimedia.org/wiki/File:Tsunami_by_hokusai_19th_century.jpg (1920 px thumbnail, 973,232 bytes) | Public domain, per the Wikimedia Commons metadata | 30 Nov 2026 | Resized to 1280 px, WebP at quality 80, 266,984 bytes |
| `starry-night.webp` | Vincent van Gogh, *The Starry Night* (1889) | https://commons.wikimedia.org/wiki/File:Van_Gogh_-_Starry_Night_-_Google_Art_Project.jpg (1920 px thumbnail, 1,381,879 bytes) | Public domain, per the Wikimedia Commons metadata | 30 Nov 2026 | Resized to 1280 px, WebP at quality 80, 418,162 bytes |
| Bust sprite sheet | A CC0 bust scan, rendered on the big PC | Added by the Bigbox runners session. Its source URL and licence go here when it lands. | CC0 | Pending | |
| `m1-card.webp` | The M1 hero render, shown live as ASCII by the `ascii-m1` scene | Our own Blender render (copied unchanged from `docs/control/staff-surface/m1-card.webp`) | Ours | 30 Nov 2026 | 48,052 bytes |

## muon3d-logo.png
- Source: MuonOS repo, recipes/boot_splash/files/logo-black.png (the official MUON3D wordmark used on the printer boot splash). Our own brand asset.
- Processing: cropped to the wordmark with an 8 px margin; white fill with the inverted luminance as the alpha mask (the source is black on opaque white), so scenes can tint it with theme colours. Not redrawn.
- Update 1 Dec: Jack sent the official logo (notes folder OFFICIAL-LOGO-jack-1201.png, 175x58). It has the same glyphs as the boot-splash wordmark, but with wider letter spacing. The file now uses the high-resolution boot-splash glyphs, each placed at the glyph positions measured from Jack's logo (828x113, 8.37:1). Nothing is redrawn.
- Final (1 Dec): Control's wordmark is live text: Krona One, weight 400, letter-spacing 0.22em (Muon3D_Fluidd src/scss/muon3d.scss:467). The asset is now exactly that, rendered from KronaOne-Regular.ttf (our media pack 05-Brand, OFL) at 256 px, 1738x224, as a white fill with an alpha mask. This replaces the boot-splash composite. To change the logo everywhere, swap this one file.
- 7 Dec: now a signed distance field of the same outlines (alpha 0.5 = edge, 16 texels), from scenes/tools/logo-sdf.py; scenes cut it at 0.5 with 1 px AA.
