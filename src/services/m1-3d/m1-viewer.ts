import type { LiveSync } from './live-sync'
import type { LedStrip, PlateTap, ScreenState } from './live-state'
import type { Look } from './look/clips/look'
import type { Playing } from './look/clips/play'
import type { LightMode, PartId } from './parts'
import type { Toolpath } from './toolpath'

/**
 * The live M1 on a stage, as the page sees it (look/look-viewer.ts draws it). It follows its printer through a LiveSync
 * (live-sync.ts), draws up to 30 times a second while anything moves and not at all while nothing does, so an idle printer
 * costs nothing. A mouse drag turns it; touch is left to the page, so a phone still scrolls past it.
 */
export interface M1Viewer {
  /** The printer to follow: where its head is, its print, the lines no file drew, and what its clips show. */
  follow: (sync: LiveSync) => void;
  /** Something changed that the sync will show: draw. */
  wake: () => void;
  /** The print to draw under the plate, in the printer's millimetres, or null for none; its colour is also the loose lines' and the filament's. */
  setPrint: (path: Toolpath | null, colour: number) => void;
  /** Whether a print's lines are on their way to this page. Without a graphics chip the drawing leaves it the processor meanwhile. */
  setArriving: (on: boolean) => void;
  /** What the base's round screen shows. */
  setScreen: (screen: ScreenState) => void;
  /** The LED strips (Klipper's color_data for `neopixel Left` and `neopixel Right`), or nulls to go by the light alone. */
  setLeds: (left: LedStrip, right: LedStrip) => void;
  /** The touches of the plate to mark; a new one pulses. */
  setTaps: (taps: PlateTap[]) => void;
  /** Draws while shown; stops drawing while scrolled away or hidden. */
  setActive: (active: boolean) => void;
  /** By day or by night, read again after the theme changes. */
  restyle: () => void;
  /** Moves the machine left by this share of the stage's width, to clear something on the right. */
  setShift: (share: number) => void;
  /** Called after each frame drawn; the first means it can be shown. */
  onFrame: (() => void) | null;
  /** Called after every frame drawn, with what it shows (for the page's data attributes and tests). */
  onDraw: ((drawn: DrawnState) => void) | null;
  /**
   * Called when it has stopped answering or lost its graphics: what it drew last is no longer now, so the still picture
   * belongs there. If it comes back, onFrame is called again with its next frame; if not, onGone.
   */
  onStall: (() => void) | null;
  /** Called once it can draw no more. `forGood`: another one would not either (the page would have to draw without a graphics chip). */
  onGone: ((forGood: boolean) => void) | null;
  /** The part under this point of the page (clientX, clientY), if any. */
  pick: (x: number, y: number) => PartId | null;
  /** Lights a part (or none) and, with `lean`, leans the camera toward it; with none, the camera eases back. */
  setFocus: (part: PartId | null, mode: LightMode, lean: boolean) => void;
  /** Where a part's middle is drawn, in CSS pixels from the canvas's top left, or null while it isn't there. */
  anchor: (part: PartId) => { x: number, y: number } | null;
  /**
   * 'top' looks straight down, the front of the printer at the bottom and X
   * to the right (as the jog buttons are seen from above), with the plate
   * hidden so the head shows; 'screen' flies straight down to the printer's
   * screen, close; 'free' goes back to where the person had it.
   */
  setView: (mode: 'free' | 'top' | 'screen') => void;
  /** Whether a mouse drag turns the model (off while a drag moves a part instead). */
  setOrbit: (on: boolean) => void;
  /** Holds the camera where it is while a part is dragged, so the target stays under the pointer. */
  holdPan: (on: boolean) => void;
  /** Where the screen's disc is drawn once the camera has flown in to it (centre and radius, CSS pixels from the canvas's top left), or null. */
  screenCircle: () => { x: number, y: number, r: number } | null;
  /** Whether the knob on the model's base is under this point of the page (clientX, clientY). */
  knobAt: (x: number, y: number) => boolean;
  /** Turns the model's knob by this many detents (negative the other way); only the picture, nothing is sent. */
  turnKnob: (detents: number) => boolean;
  /** Pushes the model's knob in for a moment, as a click does. */
  pressKnob: () => boolean;
  /** A world point, in CSS pixels from the canvas's top left. */
  project: (p: { x: number, y: number, z: number }) => { x: number, y: number } | null;
  /** Where the ray under this page point (clientX, clientY) meets the level plane at world height `y`, or null. */
  onLevel: (x: number, y: number, planeY: number) => { x: number, y: number, z: number } | null;
  /** Where that ray meets the upright plane through `through`, turned to face the camera, or null. */
  onUpright: (x: number, y: number, through: { x: number, y: number, z: number }) => { x: number, y: number, z: number } | null;
  /** Whether it can still draw. */
  alive: () => boolean;
  dispose: () => void;
}

/** What a frame showed, where a test or the page needs to know. Places are CSS pixels from the canvas's top left. */
export interface DrawnState {
  /** What each clip shows, by its name (look/clips). */
  clips: Record<string, Playing>;
  /** The picture as the clips left it. */
  look: Look;
  /** The colour the spool's filament is drawn in, 0xRRGGBB. */
  colour: number;
  /** How solid the toolhead and rail are drawn: 1, or about 0.1 while the camera looks at the screen under them. */
  headSee: number;
  /** The camera's angle down from straight above, radians (0 looks straight down). */
  phi: number;
  /** The nozzle tip, while the head's place is known. */
  nozzle: { x: number, y: number } | null;
  /** The knob: how far the page has turned it (radians) and how far off its rest it is drawn, whether it is pushed in, its middle and its rim, how often it was pressed and the deepest it went (mm). */
  knob: { angle: number, drawn: number, pushed: boolean, x: number, y: number, rim: { x: number, y: number }, presses: number, peak: number };
  /** The filament's end at the base, and the hole it goes into. */
  strand: { x: number, y: number, hole: { x: number, y: number } };
}
