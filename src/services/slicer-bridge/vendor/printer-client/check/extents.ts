// SPDX-License-Identifier: Apache-2.0
// Vendored from @muon3d/printer-client 0.6.0 (src/check/extents.ts), Copyright 2026 Muon 3D
// Technologies Limited, under the Apache License 2.0 (vendor/printer-client/LICENSE and NOTICE). Changed for
// Fluidd by tools/vendor-printer-client.cjs: relative imports without ".ts"; Object.hasOwn as hasOwnProperty.call.
// How far a sliced file really goes: the XY box of every move that extrudes while the head moves, read from the
// moves themselves. Skirt, brim, wipe tower and the start G-code's purge lines are moves like any other, so they
// count. The slicer's own statements do not: printable_area is the profile's bed, EXCLUDE_OBJECT polygons and
// first_layer_print_min/max leave out the purge lines (and often more), and any of them can be edited or missing.
// NOT covered: what the printer's own macros do (PRINT_START, PRINT_END and the like). Their moves are not in the
// file; they belong to the printer, which holds them to its own limits.
// Read as Klipper reads it: G90/G91 (G91 makes E relative too), M82/M83, G92 (moves the numbers, not the head),
// G28 (position unknown), G0 to G3 (arcs in the XY plane, by I and J). Anything that would make the numbers mean
// something else is reported in `unread`, never guessed.

/** [minX, minY, maxX, maxY], mm, in the file's starting coordinates. */
export type Extents = readonly [minX: number, minY: number, maxX: number, maxY: number];

export interface PrintExtents {
  /** What could be followed; null when nothing could. */
  bounds: Extents | null;
  /** Why the file may go further than `bounds` says, in plain words; null when every move was followed. */
  unread: string | null;
}

export interface ExtentsOptions {
  /** Bytes read between turns given to the page. */
  chunkBytes?: number;
  /** Awaited between steps; throwing from it stops the scan. */
  pause?: () => Promise<void>;
}

/** A message, not a timer: timers in a hidden tab are held to one a second. */
const yieldToPage = () => new Promise<void>(resolve => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); resolve(); };
  port2.postMessage(null);
});

const SPACE = 32, TAB = 9, LF = 10, CR = 13, SEMI = 59, DOT = 46, MINUS = 45, PLUS = 43;
const upper = (byte: number) => byte >= 97 && byte <= 122 ? byte - 32 : byte;
const isLetter = (byte: number) => byte >= 65 && byte <= 90;
const isDigit = (byte: number) => byte >= 48 && byte <= 57;
const code = (letter: string) => letter.charCodeAt(0);
const X = code('X'), Y = code('Y'), E = code('E'), I = code('I'), J = code('J'), R = code('R');
const TURN = 2 * Math.PI;
const turn = (angle: number) => ((angle % TURN) + TURN) % TURN;

class Reader {
  minX = Infinity; minY = Infinity; maxX = -Infinity; maxY = -Infinity;
  unread: string | null = null;
  /** True once later numbers cannot be trusted at all. */
  stopped = false;
  line = 0;
  /** Where the head is (NaN: unknown), and what G92 added to the file's numbers. */
  private x = NaN; private y = NaN; private offsetX = 0; private offsetY = 0; private e = NaN;
  private absolute = true; private absoluteE = true; private xyPlane = true;
  private readonly words = new Float64Array(26);
  private readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array) { this.bytes = bytes; }

  private doubt(reason: string) { this.unread ??= `${reason} (line ${this.line})`; }
  private stop(reason: string) { this.doubt(reason); this.stopped = true; }

  private point(x: number, y: number) {
    if (x < this.minX) this.minX = x;
    if (x > this.maxX) this.maxX = x;
    if (y < this.minY) this.minY = y;
    if (y > this.maxY) this.maxY = y;
  }

  /** The words of a command from `at` to `end`; absent ones are NaN. False when a word has no readable number. */
  private parse(at: number, end: number): boolean {
    const { bytes, words } = this;
    words.fill(NaN);
    let readable = true;
    while (at < end) {
      const letter = upper(bytes[at++]);
      if (letter === SEMI) break;
      if (!isLetter(letter)) continue;
      while (bytes[at] === SPACE || bytes[at] === TAB) at++;
      const negative = bytes[at] === MINUS;
      if (negative || bytes[at] === PLUS) at++;
      let number = 0, digits = 0, scale = 1;
      for (; at < end && isDigit(bytes[at]); at++, digits++) number = number * 10 + bytes[at] - 48;
      if (bytes[at] === DOT) {
        for (at++; at < end && isDigit(bytes[at]); at++, digits++, scale *= 10) number = number * 10 + bytes[at] - 48;
      }
      if (digits) words[letter - 65] = (negative ? -number : number) / scale;
      else if (letter === X || letter === Y || letter === E || letter === I || letter === J) readable = false;
    }
    return readable;
  }

  private word(letter: number) { return this.words[letter - 65]; }

  private move(g: number) {
    const wx = this.word(X), wy = this.word(Y), we = this.word(E);
    let extruding = false;
    if (!Number.isNaN(we)) {
      if (!this.absolute || !this.absoluteE) extruding = we > 0;
      else {
        extruding = !(we <= this.e);
        this.e = we;
      }
    }
    const x0 = this.x, y0 = this.y;
    const x1 = Number.isNaN(wx) ? x0 : this.absolute ? wx + this.offsetX : x0 + wx;
    const y1 = Number.isNaN(wy) ? y0 : this.absolute ? wy + this.offsetY : y0 + wy;
    this.x = x1;
    this.y = y1;
    const arc = g >= 2;
    // A prime or retraction in place adds no position.
    if (!extruding || (!arc && Number.isNaN(wx) && Number.isNaN(wy))) return;
    if (Number.isNaN(x0 + y0 + x1 + y1)) return this.doubt('it prints before the file says where the head is');
    this.point(x0, y0);
    this.point(x1, y1);
    if (arc) this.arc(g === 3, x0, y0, x1, y1);
  }

  private arc(anticlockwise: boolean, x0: number, y0: number, x1: number, y1: number) {
    const i = this.word(I), j = this.word(J);
    if (!this.absolute || !this.xyPlane || !Number.isNaN(this.word(R)) || (Number.isNaN(i) && Number.isNaN(j))) {
      return this.doubt('it has an arc that cannot be followed');
    }
    const cx = x0 + (i || 0), cy = y0 + (j || 0);
    const radius = Math.hypot(i || 0, j || 0);
    const from = Math.atan2(y0 - cy, x0 - cx), to = Math.atan2(y1 - cy, x1 - cx);
    const sweep = x0 === x1 && y0 === y1 ? TURN : turn(anticlockwise ? to - from : from - to);
    // The curve's furthest points are where it crosses east, north, west and south of its centre.
    const quarters = [[cx + radius, cy], [cx, cy + radius], [cx - radius, cy], [cx, cy - radius]];
    quarters.forEach(([x, y], quarter) => {
      const angle = quarter * Math.PI / 2;
      if (turn(anticlockwise ? angle - from : from - angle) <= sweep) this.point(x, y);
    });
  }

  /** One line, `start` to `end`, without its line break. */
  read(start: number, end: number) {
    this.line++;
    const { bytes } = this;
    let at = start;
    while (bytes[at] === SPACE || bytes[at] === TAB) at++;
    let letter = upper(bytes[at]);
    if (letter === code('N') && isDigit(bytes[at + 1])) {
      for (at++; isDigit(bytes[at]) || bytes[at] === SPACE; at++);
      letter = upper(bytes[at]);
    }
    if (at >= end || letter === SEMI) return;
    if (letter !== code('G') && letter !== code('M')) {
      if (letter === code('S') || letter === code('R') || letter === code('F')) this.macro(at, end);
      return;
    }
    let number = 0, next = at + 1;
    for (; next < end && isDigit(bytes[next]); next++) number = number * 10 + bytes[next] - 48;
    // No number, a sub-code (G29.1) or a macro's name (G29_PROBE).
    if (next === at + 1 || bytes[next] === DOT || bytes[next] === 95) return;
    if (letter === code('M')) {
      if (number === 82) this.absoluteE = true;
      else if (number === 83) this.absoluteE = false;
    } else if (number <= 3) {
      if (!this.parse(next, end)) return this.doubt('it has a move with a number that cannot be read');
      this.move(number);
    } else if (number === 90) this.absolute = true;
    else if (number === 91) this.absolute = false;
    else if (number === 17) this.xyPlane = true;
    else if (number === 18 || number === 19) this.xyPlane = false;
    else if (number === 20) this.stop('it is written in inches');
    else if (number === 28) {
      const comment = bytes.subarray(next, end).indexOf(SEMI);
      const axes = bytes.subarray(next, comment < 0 ? end : next + comment);
      const named = (axis: string) => axes.some(byte => upper(byte) === code(axis));
      const all = !named('X') && !named('Y') && !named('Z');
      if (all || named('X')) { this.x = NaN; this.offsetX = 0; }
      if (all || named('Y')) { this.y = NaN; this.offsetY = 0; }
    } else if (number === 92) {
      if (!this.parse(next, end)) return this.stop('it resets the position with a number that cannot be read');
      let wx = this.word(X), wy = this.word(Y), we = this.word(E);
      if (Number.isNaN(wx) && Number.isNaN(wy) && Number.isNaN(we) && Number.isNaN(this.word(code('Z')))) wx = wy = we = 0;
      if (!Number.isNaN(we)) this.e = we;
      if ((!Number.isNaN(wx) && Number.isNaN(this.x)) || (!Number.isNaN(wy) && Number.isNaN(this.y))) {
        return this.stop('it renames a position the file never gave');
      }
      if (!Number.isNaN(wx)) this.offsetX = this.x - wx;
      if (!Number.isNaN(wy)) this.offsetY = this.y - wy;
    }
  }

  /** The few firmware commands in a file that change what its coordinates mean. */
  private macro(at: number, end: number) {
    const text = new TextDecoder().decode(this.bytes.subarray(at, Math.min(end, at + 200))).split(';')[0].toUpperCase();
    const [name] = text.split(/\s/, 1);
    if (name === 'SET_GCODE_OFFSET') {
      if (/\s[XY](_ADJUST)?\s*=\s*(?![+-]?0*\.?0*(\s|$))/.test(text)) this.stop('it shifts the G-code origin');
    } else if (name === 'RESTORE_GCODE_STATE' || name === 'SET_KINEMATIC_POSITION' || name === 'FORCE_MOVE') {
      this.stop(`it uses ${name}`);
    }
  }
}

/** Reads the whole file once, in steps, so a large one does not hold the page. */
export async function printExtents(bytes: Uint8Array, options: ExtentsOptions = {}): Promise<PrintExtents> {
  const step = Math.max(1, options.chunkBytes ?? 512 * 1024);
  const pause = options.pause ?? yieldToPage;
  const reader = new Reader(bytes);
  let due = step;
  for (let start = 0; start < bytes.length && !reader.stopped;) {
    let end = start;
    while (end < bytes.length && bytes[end] !== LF && bytes[end] !== CR) end++;
    reader.read(start, end);
    start = end + (bytes[end] === CR && bytes[end + 1] === LF ? 2 : 1);
    if (start >= due && start < bytes.length) {
      due = start + step;
      await pause();
    }
  }
  const found = Number.isFinite(reader.minX);
  return {
    bounds: found ? [reader.minX, reader.minY, reader.maxX, reader.maxY] : null,
    unread: reader.unread ?? (found ? null : 'no printing moves were found in it'),
  };
}
