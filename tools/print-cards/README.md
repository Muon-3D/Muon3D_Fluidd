# The pictures on the cards at the top of All printers

The card pictures are not drawn by hand. These sources make them:

- `studio.c`, `models.h`: a small renderer for the bracket, the rabbit, the vase and the build plate.
- `slice.mjs`: cuts the bracket into layers, walls and gyroid infill.
- `pack.mjs`: packs the renders into one indexed picture and writes the paths beside it.

`node tools/print-cards/make.mjs` renders and packs; it needs Node and a C compiler with vector
extensions (clang). Commit the two files it writes to `src/components/printers/cards/`.
The page itself only copies and clips these pieces (`film.js`); it slices and renders nothing.
