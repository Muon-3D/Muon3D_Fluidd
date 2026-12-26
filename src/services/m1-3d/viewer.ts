import { THREE, m1, type M1Root } from './load'
import { stageColours } from './stage-colours'
import { PlacementSmoother } from './smooth-placement'
import { placeModel, type Calibration, type ModelPlacement, type ModelPose } from './pose'
import type { Toolpath } from './toolpath'
import type { LiveSync } from './live-sync'
import { middleHeight, stripsLit, tapColour, tapKey, type LedStrip, type PlateTap, type ScreenState } from './live-state'
import { Y_TOWARD_FRONT } from '@/services/machine/orientation'
import { buildAccessories } from './accessory-parts'
import { CROSSFADE_MS, type AccessoryFrame } from './accessory-motion'
import { CONTENTS_ORDER, flattenGlass } from './glass-material'
import { createRenderGate } from './render-gate'
import { createFrameLoop } from './frame-loop'
import type { PanelSeeThrough } from './accurate/panel-see-through'
import { FrameWatch, wantsCheapGlass } from './glass-cost'
import { glassChoice } from './render-options'
import { liveRenderOptions, modelSettings } from './device-settings'
import { placeAccurate } from './accurate/klipper-map'
import type { AccurateRig } from './accurate/rig'
import { LEAN_LIMIT, NO_LEAN, PART_IDS, leanToward, partMeshes, partOf, type Lean, type PartId } from './parts'
import { PartLight, type LightMode } from './part-light'
import { buildPickProxy, placePickProxy, wantsPickProxy } from './pick-proxy'
import { placementToNozzle } from './drag-map'
import { HEAD_MARGIN, easePan, panNeeded } from './head-follow'
import { KNOB_PRESS_MM, KNOB_PRESS_MS, knobGoal, knobPressDepth } from './knob'
import { buildKnobWheelGeometry, knobArcDegrees, knobDrawAngle, measureKnobArc } from './knob-wheel'
import { buildShaders, FrameBudget, HOLD_MS, isSlow, linksInBackground, markSlow, modelOverride, otherWork, softwareGraphics, stopUnderWay, untilClear, wantsSimple, yieldToPage, type LongTask } from './slow-graphics'
import { warmShaders, warmStudio, type WarmShaders } from './warm-shaders'
import { skinnedBounds } from './skinned-bounds'
import { stopState } from '@/services/control/emergency-stop'

/** Frees a model's GPU resources: geometries, materials, their textures, and a rigged mesh's bone texture. */
function disposeTree (root: THREE.Object3D) {
  root.traverse(o => {
    const mesh = o as THREE.SkinnedMesh
    mesh.geometry?.dispose()
    if (mesh.isSkinnedMesh) mesh.skeleton?.dispose()
    for (const m of ([] as THREE.Material[]).concat(mesh.material ?? [])) {
      for (const value of Object.values(m)) if (value instanceof THREE.Texture) value.dispose()
      m.dispose()
    }
  })
}

/**
 * The live M1 on a stage: the photoreal model, lit as its product shots
 * are, in front of the stage's own backdrop. It follows its printer through
 * a LiveSync (live-sync.ts), drawing up to 30 times a second while anything
 * moves and not at all while nothing does, so an idle printer costs nothing.
 * A mouse drag turns it; touch is left to the page, so a phone still
 * scrolls past it.
 *
 * The lighting and the studio environment follow the model's own viewer
 * (m1-model/src/04-viewer.js), which measured them against the photographs.
 */
export interface M1Viewer {
  /** The printer to follow: where its head is, its print, the lines no file drew. */
  follow: (sync: LiveSync) => void;
  /** Something changed that the sync will show: draw. */
  wake: () => void;
  /** The print to draw under the plate, in the printer's millimetres, or null for none; its colour is also the loose lines'. */
  setPrint: (path: Toolpath | null, colour: number) => void;
  /** What the base's round screen shows. */
  setScreen: (screen: ScreenState) => void;
  /** The LED strips (Klipper's color_data for `neopixel Left` and `neopixel Right`), or nulls to go by the light alone. */
  setLeds: (left: LedStrip, right: LedStrip) => void;
  /** The touches of the plate to mark; a new one pulses. */
  setTaps: (taps: PlateTap[]) => void;
  /** Draws while shown; stops drawing while scrolled away or hidden. */
  setActive: (active: boolean) => void;
  /** Reads the stage's colours again, after the theme changes. */
  restyle: () => void;
  /** Moves the machine left by this share of the stage's width, to clear something on the right. */
  setShift: (share: number) => void;
  /** Called after each frame drawn; the first means it can be shown. */
  onFrame: (() => void) | null;
  /** Called after every frame drawn with the model shown and the accessories as drawn (for the page's data attributes and tests). */
  onDraw: ((drawn: DrawnState) => void) | null;
  /** Called once it can draw no more (its graphics context is gone for good): show the picture again, and start another. */
  onGone?: (() => void) | null;
  /** The part under this point of the page (clientX, clientY), if any. */
  pick: (x: number, y: number) => PartId | null;
  /** Lights a part (or none) and, with `lean`, leans the camera toward it; with none, the camera eases back. */
  setFocus: (part: PartId | null, mode: LightMode, lean: boolean) => void;
  /** Where a part's middle is drawn, in CSS pixels from the canvas's top left, or null if this model hasn't it. */
  anchor: (part: PartId) => { x: number, y: number } | null;
  /**
   * 'top' looks straight down, the front of the printer at the bottom and X
   * to the right (as the jog buttons are seen from above), with the plate
   * hidden so the head shows; 'screen' flies in square-on to the printer's
   * screen, close; 'free' goes back to where the person had it.
   */
  setView: (mode: 'free' | 'top' | 'screen') => void;
  /** Whether a mouse drag turns the model (off while a drag moves a part instead). */
  setOrbit: (on: boolean) => void;
  /** Holds the camera where it is while a part is dragged, so the target stays under the pointer; false lets it follow the nozzle again. */
  holdPan: (on: boolean) => void;
  /** Where the screen's disc is drawn once the camera has flown in to it (centre and radius, CSS pixels from the canvas's top left), or null. Only after setView('screen'). */
  screenCircle: () => { x: number, y: number, r: number } | null;
  /** Whether the knob on the model's base is under this point of the page (clientX, clientY). */
  knobAt: (x: number, y: number) => boolean;
  /** Turns the model's knob by this many detents (negative the other way); only the picture, nothing is sent. False if this model has no knob. */
  turnKnob: (detents: number) => boolean;
  /** Pushes the model's knob in for a moment, as a click does. False if this model has no knob. */
  pressKnob: () => boolean;
  /** Whether this is the accurate model, the one whose millimetres a drag can be read in. */
  readonly accurate: boolean;
  /** A world point, in CSS pixels from the canvas's top left. */
  project: (p: { x: number, y: number, z: number }) => { x: number, y: number } | null;
  /** Where the ray under this page point (clientX, clientY) meets the level plane at world height `y`, or null. */
  onLevel: (x: number, y: number, planeY: number) => { x: number, y: number, z: number } | null;
  /** Where that ray meets the upright plane through `through`, turned to face the camera, or null. */
  onUpright: (x: number, y: number, through: { x: number, y: number, z: number }) => { x: number, y: number, z: number } | null;
  dispose: () => void;
  /** Whether it can still draw, for a viewer whose canvas the page can't ask (look/look-viewer.ts). */
  alive?: () => boolean;
}

/** What a frame drew: which model, and the plate, hose, column and filament as placed. */
export interface DrawnState {
  model: 'pending' | 'accurate' | 'simple';
  accessories: AccessoryFrame | null;
  /** What the clips show, by their name (look/clips), in the new look. */
  clips?: Record<string, { state: string, move: string | null }>;
  /** The picture as the clips left it (look/clips/look.ts), for the preview and its tests. */
  look?: import('./look/clips/look').Look;
  /** Whether the spool on the back is drawn, and whether the power socket has its plug (or jack). */
  spool: boolean;
  plug: boolean;
  /** The colour the spool's filament is drawn in (0xRRGGBB), on the accurate model. */
  colour: number | null;
  /** How much shows through the build plate, 0 to 1, on the accurate model. */
  seeThrough: number | null;
  /** How solid the toolhead and rail are drawn, 1 solid to about 0.1 at the panel view (the accurate model), else null. */
  headSee: number | null;
  /** The camera's angle down from straight above, radians (0 looks straight down). */
  phi: number;
  /** Where the nozzle tip is drawn, in CSS pixels from the canvas's top left (the accurate model, with the head homed), else null. */
  nozzle: { x: number, y: number } | null;
  /** How far the knob is turned (radians, as drawn) and whether it is pushed in; null if this model has none. */
  knob: { angle: number, pushed: boolean, x: number, y: number, rim: { x: number, y: number }, presses: number, peak: number, arc: number } | null;
  /** Where the filament's end is drawn and where the hole it goes into is, in CSS pixels from the canvas's top left (the accurate model), else null. */
  strand: { x: number, y: number, hole: { x: number, y: number } } | null;
}

/** Seen from the mast side and a little above, as the s1_1 product shot is. */
const VIEW = { theta: -0.366, phi: 1.033 }
/** From well above down to a little under the plate, where the print hangs. */
const PHI_RANGE = [0.72, 1.62]
/** Following the printer, a frame at most this often (30 a second); a turn by hand draws every frame. */
const FRAME_MS = 1000 / 30
/** A new mark on the plate swells and settles over this long. */
const PULSE_MS = 900
/** The most marks on the plate at once. */
const MAX_TAPS = 256

/** The share of the stage the machine fills, edge to edge. */
const FILL = 0.86
/** Straight down, nearly: exactly 0 has no "up" to look along. */
const TOP_PHI = 0.0015
/** Flying in to the screen, it fills this share of the stage's height; each frame closes this share of the gap. */
const SCREEN_FILL = 0.62
/**
 * Which way the camera flies in to the screen. false (Jack, 11 Nov: "the screen sits flat on the base"): straight down, the
 * live screen laid on the model's own disc, knob beside it. true: the 10 Nov flight, square-on from the side of the machine
 * the screen is on, the live screen opening over the dimmed stage as an overlay. One switch; aimAtScreenSideOn is the whole of it.
 */
const SCREEN_FLY_SIDE_ON = false
/** The flight in to the screen and back, ms: timed, not eased per frame, so slow frames don't stretch it (as M1Screen's FLY_MS). */
const FLIGHT_MS = 380
/** Each frame the lean closes this share of the gap: about 450 ms to settle at 30 frames a second, easing out. */
const LEAN_EASE = 0.16

/** The studio's and the simple model's shaders get this long; then they are drawn all the same, so the wait always ends. */
const STUDIO_GIVE_UP_MS = 10_000
const SIMPLE_GIVE_UP_MS = 60_000
/** The accurate model gets this long to load before the simple one is shown instead. */
const ACCURATE_TIMEOUT_MS = 20000
/** Loading works this long (ms) before it lets the page have a turn. */
const SLICE_MS = 16
/** No model is built or moved while a stop is being sent. */
const stopBusy = () => stopUnderWay(stopState)
/** Between two pieces of loading: the page's turn, and the end of any stop under way. */
async function step () {
  await yieldToPage()
  await untilClear(stopBusy)
}

/** A pause for long work: the page gets its turn once SLICE_MS have gone by; false once `current` says to give up. */
function pacer (current: () => boolean): () => Promise<boolean> {
  let since = 0
  return async () => {
    if (performance.now() - since < SLICE_MS && !stopBusy()) return current()
    await step()
    since = performance.now()
    return current()
  }
}

/**
 * The model on the stage, whichever it is: the accurate M1 (a GLB, loaded
 * when the view first opens) or the simple one built in code, which is also
 * what shows if the GLB can't load.
 */
interface Rig {
  kind: 'pending' | 'accurate' | 'simple';
  root: THREE.Object3D;
  /** The plate and what hangs from it: the print, the loose lines, the touches. */
  cargo: THREE.Object3D;
  /** Print coordinates to the cargo's space. */
  printFrame: THREE.Matrix4;
  place: (pose: ModelPose) => ModelPlacement;
  /** Poses the model and lights its strips. */
  show: (placement: ModelPlacement, led: boolean) => void;
  setSpool: (shown: boolean) => void;
  setScreen: (screen: ScreenState) => void;
  setLeds: (left: LedStrip, right: LedStrip) => void;
  apply: (accessories: AccessoryFrame, partGone: boolean) => void;
  plateOff: () => number;
  plateOffBox: THREE.Box3;
  setColour: (colour: number) => void;
  /** Swaps the transmissive glass for a plain one, if this model has any. */
  useCheapGlass: () => void;
  /** The toolhead and rail fading clear at the panel view (accurate model only). */
  panelView: PanelSeeThrough | null;
  /** Whether the spool is drawn now, and whether the power socket is filled. */
  fittings: () => { spool: boolean, plug: boolean, colour: number | null, seeThrough: number | null };
}

/** ?m1glass=cheap or real forces the glass plate's kind, for measuring; otherwise the device decides. */
function glassOverride (): 'cheap' | 'real' | null {
  try {
    const v = new URLSearchParams(location.search).get('m1glass')
    return v === 'cheap' || v === 'real' ? v : null
  } catch {
    return null
  }
}

/** The studio the model is lit by: a soft sky, a grey horizon and a darker floor, with softboxes. */
async function studioEnv (renderer: THREE.WebGLRenderer, inSoftware: boolean, pause: () => Promise<boolean>): Promise<THREE.Texture | null> {
  const W = 1024
  const H = 512
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const x = c.getContext('2d') as CanvasRenderingContext2D
  const sky = 0.86
  const floor = 1.30
  const lift = (hex: string, w: number) => {
    const n = parseInt(hex.slice(1), 16)
    const k = (v: number) => Math.round(Math.min(255, Math.max(0, v * w)))
    return `rgb(${k(n >> 16 & 255)},${k(n >> 8 & 255)},${k(n & 255)})`
  }
  const g = x.createLinearGradient(0, 0, 0, H)
  const stops: Array<[number, string, number]> = [
    [0.00, '#ffffff', sky], [0.20, '#fcfbf9', sky], [0.245, '#f8f7f4', sky], [0.255, '#c4c3be', sky],
    [0.40, '#9e9d99', floor], [0.46, '#7d7c77', floor], [0.54, '#6a6964', floor], [0.62, '#8a8985', floor],
    [0.72, '#aba9a5', floor], [0.86, '#bfbdb9', floor], [1.00, '#c7c5c1', floor]
  ]
  for (const [at, hex, w] of stops) g.addColorStop(at, lift(hex, w))
  x.fillStyle = g
  x.fillRect(0, 0, W, H)

  const softbox = (cx: number, cy: number, w: number, h: number, level: number, tint?: string) => {
    if (cy < H * 0.45 && !tint) level *= sky
    const r = Math.max(w, h) / 2
    const grad = x.createRadialGradient(cx, cy, 0, cx, cy, r)
    grad.addColorStop(0, tint ?? `rgba(255,255,255,${level})`)
    grad.addColorStop(0.55, `rgba(255,255,255,${level * 0.55})`)
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    x.fillStyle = grad
    x.save()
    x.translate(cx, cy)
    x.scale(w / (2 * r), h / (2 * r))
    x.beginPath()
    x.arc(0, 0, r, 0, Math.PI * 2)
    x.fill()
    x.restore()
  }
  softbox(W * 0.24, H * 0.17, 440, 280, 1.0)
  softbox(W * 0.24, H * 0.15, 190, 120, 1.0)
  softbox(W * 0.72, H * 0.28, 500, 320, 0.66)
  softbox(W * 0.72, H * 0.25, 170, 110, 0.9)
  softbox(W * 0.96, H * 0.13, 180, 120, 0.95)
  softbox(W * 0.02, H * 0.13, 180, 120, 0.95)
  softbox(W * 0.50, H * 0.40, 380, 150, 0.26, 'rgba(244,242,238,0.55)')
  softbox(W * 0.50, H * 0.02, 900, 180, 0.7)

  const texture = new THREE.CanvasTexture(c)
  texture.mapping = THREE.EquirectangularReflectionMapping
  texture.colorSpace = THREE.SRGBColorSpace
  const pmrem = new THREE.PMREMGenerator(renderer)
  // Its shaders first, so that drawing the reflections waits for none.
  // 'slow' is drawn all the same: there is no other studio to take.
  const built = await buildShaders([() => warmStudio(renderer, pmrem, W)], linksInBackground(renderer, inSoftware), {
    pause,
    giveUpMs: STUDIO_GIVE_UP_MS,
    programs: () => renderer.info.programs ?? [],
    lost: () => renderer.getContext().isContextLost()
  })
  if (built === 'gone') {
    pmrem.dispose()
    texture.dispose()
    return null
  }
  const env = pmrem.fromEquirectangular(texture).texture
  pmrem.dispose()
  texture.dispose()
  return env
}

/**
 * The box round what is drawn. Box3.setFromObject counts hidden parts too
 * (the spool, the print), and a part is hidden when any group above it is,
 * so each mesh's whole chain is checked.
 */
function shownBox (root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true)
  const box = new THREE.Box3()
  const part = new THREE.Box3()
  root.traverse(o => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    for (let p: THREE.Object3D | null = mesh; p && p !== root.parent; p = p.parent) if (!p.visible) return
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    part.copy(mesh.geometry.boundingBox as THREE.Box3).applyMatrix4(mesh.matrixWorld)
    box.union(part)
  })
  return box
}

/** The distance at which the box fills `FILL` of the view, and how far off-centre it then sits. */
function fit (camera: THREE.PerspectiveCamera, box: THREE.Box3, target: THREE.Vector3, dir: THREE.Vector3) {
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(i => new THREE.Vector3(
    i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z))
  const extent = (distance: number) => {
    camera.position.copy(target).addScaledVector(dir, distance)
    camera.lookAt(target)
    camera.updateMatrixWorld(true)
    let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity
    for (const c of corners) {
      const p = c.clone().project(camera)
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y)
    }
    return { x0, x1, y0, y1 }
  }
  let lo = 100
  let hi = 20000
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    const e = extent(mid)
    if (Math.max(e.x1 - e.x0, e.y1 - e.y0) / 2 > FILL) lo = mid
    else hi = mid
  }
  const e = extent(hi)
  return { distance: hi, centre: [(e.x0 + e.x1) / 2, (e.y0 + e.y1) / 2] }
}

/**
 * The stage's backdrop (PrinterStage's radial gradient, in the theme's
 * colours), drawn into the scene. The glass plate refracts what's behind
 * it, so the scene needs an opaque background to see through; on a
 * transparent one the plate turns milky white.
 */
function stageBackdrop (width: number, height: number, colours: [string, string, string]): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = Math.max(2, Math.round(width / 4))
  c.height = Math.max(2, Math.round(height / 4))
  const x = c.getContext('2d') as CanvasRenderingContext2D
  // radial-gradient(120% 90% at 50% 40%, hi 0%, mid 62%, lo 100%)
  x.translate(c.width * 0.5, c.height * 0.4)
  x.scale(1.2 * c.width, 0.9 * c.height)
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 1)
  g.addColorStop(0, colours[0])
  g.addColorStop(0.62, colours[1])
  g.addColorStop(1, colours[2])
  x.fillStyle = g
  x.fillRect(-1, -1, 2, 2)
  const texture = new THREE.CanvasTexture(c)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/**
 * Measures the built model with the head centred and the bed at the bottom:
 * the plate's edges and underside, and the nozzle tip (the highest brass on
 * the head). From these the printer's millimetres place the head and the
 * bed (pose.ts), and the print hangs from the plate in the same
 * millimetres: `printFrame` takes a point (x, y, z) to the bed's own space,
 * x from the plate's left edge, y from the edge orientation.ts names, z down
 * from its underside.
 */
function calibrate (model: M1Root, mats: Record<string, THREE.Material>) {
  const dim = m1().DIM
  Object.assign(model.userData.state, { headX: 0, headZ: 0, z: 0, fold: 0 })
  model.userData.apply()
  model.updateMatrixWorld(true)

  const plate = new THREE.Box3().setFromObject(model.getObjectByName('glassPlate') as THREE.Object3D)
  let tip: THREE.Box3 | null = null
  ;(model.userData.pod as THREE.Object3D).traverse(o => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || mesh.material !== mats.brass) return
    const box = new THREE.Box3().setFromObject(mesh)
    if (!tip || box.max.y > tip.max.y) tip = box
  })
  const tipBox = (tip ?? new THREE.Box3(new THREE.Vector3(), new THREE.Vector3())) as THREE.Box3
  const tipCentre = tipBox.getCenter(new THREE.Vector3())

  const cal: Calibration = {
    plateLeft: plate.min.x,
    plateFront: plate.max.z,
    plateBack: plate.min.z,
    plateUnderside: plate.min.y,
    nozzleX: tipCentre.x,
    nozzleZ: tipCentre.z,
    tipTop: tipBox.max.y,
    travelX: dim.travelX,
    travelZ: dim.travelZ,
    bedTravel: dim.bedTravel
  }

  const bed = (model.getObjectByName('bedLift') as THREE.Object3D).getWorldPosition(new THREE.Vector3())
  // Y from the plate's back edge toward the front (orientation.ts): with Z
  // building down, that keeps the part as it was sliced rather than mirrored.
  const printFrame = new THREE.Matrix4().set(
    1, 0, 0, plate.min.x - bed.x,
    0, 0, -1, plate.min.y - bed.y,
    0, Y_TOWARD_FRONT ? 1 : -1, 0, (Y_TOWARD_FRONT ? plate.min.z : plate.max.z) - bed.z,
    0, 0, 0, 1
  )
  return { cal, printFrame }
}

/** Puts the live M1 on `canvas`. Throws when the browser can't draw WebGL; the stage then keeps its picture. */
export function createViewer (canvas: HTMLCanvasElement): M1Viewer {
  // Marks for the browser's performance timeline: how long the build, the shaders and the first frame take on this device.
  performance.mark('m1:create')
  // Drawn by the processor, and no model asked for by hand: the simple model, with nothing costly around it.
  const override = modelOverride()
  const software = softwareGraphics()
  const bare = software && override === null
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !bare, powerPreference: 'default' })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.85
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  // Reading a program's log waits for its link, and the log is for whoever writes shaders: not in the built app.
  renderer.debug.checkShaderErrors = !import.meta.env.PROD

  const scene = new THREE.Scene()
  /** The studio's light, made as a step of its own before the first model. */
  let env: THREE.Texture | null = null
  let making: Promise<void> | null = null
  const ensureEnv = () => {
    if (env) return Promise.resolve()
    making ??= studioEnv(renderer, software, async () => {
      await step()
      return !disposed
    }).then(made => {
      // Gone meanwhile: nobody else would free it.
      if (disposed) made?.dispose()
      else if (made) scene.environment = env = made
    }).finally(() => { making = null })
    return making
  }
  // The studio's reflections held down, so the white shell keeps its shading rather than washing out.
  scene.environmentIntensity = 0.6

  const key = new THREE.DirectionalLight(0xffffff, 1.85)
  key.position.set(-520, 780, 640)
  // Settings > G-code preview and 3D > Detail: Low draws without the shadow.
  const asked = liveRenderOptions(canvas.clientWidth)
  const detail = bare ? { ...asked, shadows: false, shadowMapSize: 512 } : asked
  key.castShadow = detail.shadows
  key.shadow.mapSize.set(detail.shadowMapSize, detail.shadowMapSize)
  Object.assign(key.shadow.camera, { near: 20, far: 2600, left: -420, right: 420, top: 480, bottom: -180 })
  key.shadow.bias = -0.0006
  key.shadow.normalBias = 1.35
  key.shadow.radius = 5
  scene.add(key)
  const fill = new THREE.DirectionalLight(0xf6f4f1, 0.5)
  fill.position.set(700, 380, 300)
  scene.add(fill)
  const rim = new THREE.DirectionalLight(0xffffff, 0.5)
  rim.position.set(180, 460, -840)
  scene.add(rim)
  scene.add(new THREE.HemisphereLight(0xfffdf9, 0xa8a6a3, 0.14))

  // Only the shadow is drawn on the floor; the backdrop is the floor.
  const shadowMaterial = new THREE.ShadowMaterial({ opacity: 0.16 })
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), shadowMaterial)
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.4
  ground.receiveShadow = true
  ground.visible = detail.shadows
  scene.add(ground)

  // The part, the lines no file drew, and the line being laid now, all in the filament's colour.
  const partMaterial = new THREE.LineBasicMaterial({ color: 0xc00a66, transparent: true })
  const tapMaterial = new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true })

  /** The simple model, built in code (vendor/03-model.js), with its accessories. */
  function buildSimpleRig (): Rig {
    const mats = m1().buildMaterials()
    flattenGlass(mats)
    const model: M1Root = m1().build(mats)
    scene.add(model)
    // Materials that lean on scene.environment lose their own envMapIntensity; giving each the map keeps it.
    model.traverse(o => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      for (const m of ([] as THREE.Material[]).concat(mesh.material)) {
        const std = m as THREE.MeshStandardMaterial
        if (env && std && std.envMapIntensity !== undefined && !std.envMap) {
          std.envMap = env
          std.needsUpdate = true
        }
      }
    })
    const state = model.userData.state
    state.showPrint = false
    state.showSpool = true
    const { cal, printFrame } = calibrate(model, mats)
    model.userData.apply()
    // The plate coming off and going back, the hose's end, the spool and the filament (accessory-parts.ts).
    const parts = buildAccessories(model, mats, opacity => {
      partMaterial.opacity = opacity
      tapMaterial.opacity = opacity
    })
    const spool = model.userData.spool as THREE.Object3D | undefined
    const powerPort = model.getObjectByName('powerPort')
    return {
      kind: 'simple',
      root: model,
      cargo: parts.cargo,
      printFrame,
      place: pose => placeModel(pose, cal),
      show (placement, led) {
        Object.assign(state, placement, { led })
        model.userData.apply()
      },
      setSpool (shown) { state.showSpool = shown },
      setScreen (screen) {
        Object.assign(state, screen)
        model.userData.apply()
      },
      setLeds (left, right) { Object.assign(state, { ledLeft: left, ledRight: right }) },
      apply: parts.apply,
      plateOff: parts.plateOff,
      plateOffBox: parts.plateOffBox,
      setColour: parts.setColour,
      useCheapGlass () { /* the simple model's glass is already flat */ },
      panelView: null,
      fittings: () => ({ spool: !!spool?.visible, plug: !!powerPort, colour: null, seeThrough: null })
    }
  }

  /** The accurate model: nodes driven by name from Klipper's position; the plate, the hose's end and the column (accurate/accessories.ts). */
  function accurateRig (a: AccurateRig): Rig {
    // The print rides in the opaque pass, so it is in the glass's transmission pass and seen through the plate.
    partMaterial.transparent = false
    tapMaterial.transparent = false
    partMaterial.opacity = 1
    tapMaterial.opacity = 1
    partMaterial.needsUpdate = true
    tapMaterial.needsUpdate = true
    return {
      kind: 'accurate',
      root: a.root,
      cargo: a.cargo,
      printFrame: a.printFrame,
      place: placeAccurate,
      show (placement, led) {
        a.place(placement)
        a.lights.setLed(led)
      },
      setSpool: shown => a.spool.setShown(shown),
      setScreen: screen => a.lights.setScreen(screen),
      setLeds: (left, right) => a.lights.setLeds(left, right),
      apply: a.apply,
      plateOff: a.plateOff,
      plateOffBox: a.plateOffBox,
      setColour: colour => a.spool.setColour(colour),
      useCheapGlass () { a.useCheapGlass() },
      panelView: a.panelView,
      fittings: () => ({ spool: a.spool.shown(), plug: !!a.plug, colour: a.spool.colour(), seeThrough: plateSeeThrough(a.root) })
    }
  }

  /** How much of what is behind the build plate shows through it as drawn now, 0 to 1 (the glass's transmission, or what its plain stand-in lets by). */
  function plateSeeThrough (root: THREE.Object3D): number | null {
    let material: THREE.MeshPhysicalMaterial | null = null
    root.getObjectByName('M1_BuildPlate_Glass')?.traverse(o => {
      const mesh = o as THREE.Mesh
      if (!material && mesh.isMesh) material = mesh.material as THREE.MeshPhysicalMaterial
    })
    if (!material) return null
    material = material as THREE.MeshPhysicalMaterial
    return material.transmission > 0 ? material.transmission : 1 - material.opacity
  }

  // Until a model is adopted there is only a place to hang the print.
  let rig: Rig = {
    kind: 'pending',
    root: new THREE.Group(),
    cargo: new THREE.Group(),
    printFrame: new THREE.Matrix4(),
    place: pose => placeModel(pose, { plateLeft: 0, plateFront: 0, plateBack: 0, plateUnderside: 0, nozzleX: 0, nozzleZ: 0, tipTop: 0, travelX: 1, travelZ: 1, bedTravel: 1 }),
    show () { /* nothing yet */ },
    setSpool () { /* nothing yet */ },
    setScreen () { /* nothing yet */ },
    setLeds () { /* nothing yet */ },
    apply () { /* nothing yet */ },
    plateOff: () => 0,
    plateOffBox: new THREE.Box3(),
    setColour () { /* nothing yet */ },
    useCheapGlass () { /* nothing yet */ },
    panelView: null,
    fittings: () => ({ spool: false, plug: false, colour: null, seeThrough: null })
  }
  scene.add(rig.root)

  /** Hangs `object` from the plate, in the printer's millimetres: it goes where the plate goes. */
  const onPlate = <T extends THREE.Object3D>(object: T): T => {
    object.matrixAutoUpdate = false
    object.matrix.copy(rig.printFrame)
    object.frustumCulled = false
    object.renderOrder = CONTENTS_ORDER
    rig.cargo.add(object)
    plated.push(object)
    return object
  }
  const plated: THREE.Object3D[] = []
  let print: THREE.LineSegments | null = null
  let toolpath: Toolpath | null = null

  const traceGeometry = new THREE.BufferGeometry()
  let traceAttribute: THREE.BufferAttribute | null = null
  onPlate(new THREE.LineSegments(traceGeometry, partMaterial))
  const traceShown = { trace: null as unknown, version: -1, count: 0 }

  const nibPositions = new Float32Array(6)
  const nibGeometry = new THREE.BufferGeometry()
  nibGeometry.setAttribute('position', new THREE.BufferAttribute(nibPositions, 3).setUsage(THREE.DynamicDrawUsage))
  const nib = onPlate(new THREE.LineSegments(nibGeometry, partMaterial))
  nib.visible = false

  // The touches of the plate: a bead each, just under it, where the nozzle met it.
  const tapGeometry = new THREE.SphereGeometry(2.6, 18, 12)
  const tapMarks = onPlate(new THREE.InstancedMesh(tapGeometry, tapMaterial, MAX_TAPS))
  tapMarks.count = 0
  let taps: PlateTap[] = []
  const tapSeen = new Map<string, number>()
  const tapMatrix = new THREE.Matrix4()
  const tapColourOf = new THREE.Color()

  const camera = new THREE.PerspectiveCamera(22.4, 1, 2, 8000)
  // The stage makes room for the plate while it is off, beside the printer.
  const onBox = new THREE.Box3()
  const offBox = new THREE.Box3()
  const box = new THREE.Box3()
  const target = box.getCenter(new THREE.Vector3())
  const view = { theta: VIEW.theta, phi: VIEW.phi, goalTheta: VIEW.theta, goalPhi: VIEW.phi }
  let distance = 1300
  /** The lean toward a pointed-at part, on top of the person's own view, and where it is going. */
  const lean: Lean = { ...NO_LEAN }
  let leanGoal: Lean = { ...NO_LEAN }
  /** The part pointed at; its middle is measured once, when it is pointed at (the hose's bounds cost too much to measure each frame). */
  let focus: { part: PartId, mode: LightMode, lean: boolean, centred: boolean } | null = null
  const light = new PartLight()
  let viewMode: 'free' | 'top' | 'screen' = 'free'
  /** How far the camera has flown in to the screen (0 out, 1 in), where it is going, and what it flies to. */
  let zoom = 0
  let zoomGoal = 0
  const zoomPoint = new THREE.Vector3()
  let zoomDistance = 0
  /** The flight under way into or out of the screen view: from where, and since when. */
  let flight: { at: number, theta: number, phi: number, zoom: number } | null = null
  /** The person's own view, kept while the camera looks straight down. */
  let freeView = { theta: VIEW.theta, phi: VIEW.phi }
  let orbit = true
  const raycaster = new THREE.Raycaster()
  const focusPoint = new THREE.Vector3()
  let centre = [0, 0]
  let shift = 0
  let width = 0
  let height = 0

  const direction = () => {
    const theta = view.theta + lean.theta
    const phi = viewMode !== 'free' ? view.phi : Math.min(PHI_RANGE[1], Math.max(PHI_RANGE[0], view.phi + lean.phi))
    return new THREE.Vector3(Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta))
  }

  /** How far the camera is panned to keep the nozzle on the stage, in the scene's units (right and up of the camera), and where that is going. */
  const pan = { right: 0, up: 0 }
  const panGoal = { right: 0, up: 0 }
  /** A part is being dragged: the pan stays where it is, so the picture does not slide under the pointer. */
  let panHeld = false
  /** The nozzle tip in the scene while the accurate model's head is homed, and where it was drawn. */
  const nozzleAt = new THREE.Vector3()
  let nozzleKnown = false
  let nozzlePx: { x: number, y: number } | null = null

  const frame = () => {
    camera.position.copy(target).addScaledVector(direction(), distance)
    camera.lookAt(target)
    if (pan.right || pan.up) {
      // Slid sideways, not turned: the camera looks the same way, from further along its own right and up.
      camera.updateMatrixWorld()
      const e = camera.matrixWorld.elements
      camera.position.x += e[0] * pan.right + e[4] * pan.up
      camera.position.y += e[1] * pan.right + e[5] * pan.up
      camera.position.z += e[2] * pan.right + e[6] * pan.up
    }
    // Centre the machine itself, not its box's middle, then move it left by `shift`.
    const dx = (centre[0] + shift * 2) * width / 2
    const dy = -centre[1] * height / 2
    camera.setViewOffset(width, height, dx, dy, width, height)
  }

  const refit = () => {
    if (!width || !height) return
    camera.aspect = width / height
    camera.clearViewOffset()
    const off = rig.plateOff()
    box.min.lerpVectors(onBox.min, offBox.min, off)
    box.max.lerpVectors(onBox.max, offBox.max, off)
    box.getCenter(target)
    const f = fit(camera, box, target, direction())
    distance = f.distance * (1 - LEAN_LIMIT.closer * lean.closer)
    centre = f.centre
    // Leaning, the camera also looks a little toward the part.
    if (focus?.centred && lean.closer > 0) target.lerp(focusPoint, 0.12 * lean.closer)
    // Flying in to the screen: closer, looking at its middle.
    if (zoom > 1e-4) {
      distance += (zoomDistance - distance) * zoom
      target.lerp(zoomPoint, zoom)
      centre = [centre[0] * (1 - zoom), centre[1] * (1 - zoom)]
    }
  }

  /**
   * Slides the camera along just far enough to keep the nozzle inside the
   * stage (head-follow.ts), and back as it returns. Leaves the camera framed.
   * Whether it is still on its way.
   */
  function followHead (): boolean {
    const here = { right: pan.right, up: pan.up }
    panGoal.right = here.right
    panGoal.up = here.up
    if (!panHeld) {
      panGoal.right = 0
      panGoal.up = 0
    }
    if (!panHeld && nozzleKnown && zoomGoal === 0 && !flight) {
      // Where the nozzle would be seen with no pan: that is what the pan is measured from.
      pan.right = 0
      pan.up = 0
      frame()
      camera.updateMatrixWorld()
      const ndc = nozzleAt.clone().project(camera)
      const depth = -nozzleAt.clone().applyMatrix4(camera.matrixWorldInverse).z
      const need = panNeeded(ndc.x, ndc.y, HEAD_MARGIN)
      const halfHeight = depth * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
      panGoal.right = need.right * halfHeight * camera.aspect
      panGoal.up = need.up * halfHeight
    }
    pan.right = easePan(here.right, panGoal.right)
    pan.up = easePan(here.up, panGoal.up)
    frame()
    if (nozzleKnown) {
      camera.updateMatrixWorld()
      const v = nozzleAt.clone().project(camera)
      nozzlePx = { x: Math.round((v.x + 1) / 2 * width), y: Math.round((1 - v.y) / 2 * height) }
    } else {
      nozzlePx = null
    }
    return pan.right !== panGoal.right || pan.up !== panGoal.up
  }

  /** Named nodes of the model shown, found once per model rather than by name on every call. */
  let nodes: Map<string, THREE.Object3D | null> = new Map()
  function named (name: string): THREE.Object3D | null {
    let node = nodes.get(name)
    if (node === undefined) {
      node = rig.root.getObjectByName(name) ?? null
      nodes.set(name, node)
    }
    return node
  }

  /** Each part's meshes in the model shown, found once per model rather than by name on every pick and frame. */
  let partsOf: Map<PartId, THREE.Mesh[]> = new Map()
  function meshesOf (part: PartId): THREE.Mesh[] {
    let meshes = partsOf.get(part)
    if (!meshes) {
      meshes = partMeshes(rig.root, part)
      partsOf.set(part, meshes)
    }
    return meshes
  }
  /** The coarse stand-ins a pick tests (pick-proxy.ts), made on the first pick of a model. */
  let proxies: Map<THREE.Mesh, THREE.Mesh> = new Map()
  function proxyOf (mesh: THREE.Mesh): THREE.Mesh {
    if (!wantsPickProxy(mesh)) return mesh
    let proxy = proxies.get(mesh)
    if (!proxy) {
      proxy = buildPickProxy(mesh)
      proxies.set(mesh, proxy)
    }
    placePickProxy(proxy, mesh)
    return proxy
  }

  /** A part's middle in the scene, or null if this model hasn't it. */
  function partCentre (part: PartId, into: THREE.Vector3): THREE.Vector3 | null {
    const meshes = meshesOf(part)
    if (!meshes.length) return null
    const b = new THREE.Box3()
    for (const m of meshes) b.expandByObject(m)
    return b.getCenter(into)
  }

  /** Hides or shows the plate and what it carries (the bed stage on the accurate model, the bed lift on the simple one). */
  function showPlate (shown: boolean) {
    for (const name of ['M1_Z_Stage', 'bedLift']) {
      const node = named(name)
      if (node) node.visible = shown
    }
    for (const o of plated) o.visible = shown
  }

  /** The ray under a page point, or null before the first frame. */
  function rayAt (x: number, y: number): THREE.Ray | null {
    if (!ready || !width || !height) return null
    const r = canvas.getBoundingClientRect()
    raycaster.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera)
    return raycaster.ray
  }

  /** The round screen's own meshes (the accurate model's panel, the simple model's display), not the knob beside it. */
  function screenFace (): THREE.Object3D | null {
    for (const name of ['M1_Panel_Screen', 'display']) {
      const node = named(name)
      if (node) return node
    }
    return null
  }

  /** The screen's middle and its radius in the scene, measured as it is now. */
  const faceBox = new THREE.Box3()
  const faceSize = new THREE.Vector3()
  function measureScreen (): { radius: number } | null {
    const face = screenFace()
    if (!face) return null
    faceBox.makeEmpty().expandByObject(face)
    if (faceBox.isEmpty()) return null
    faceBox.getCenter(zoomPoint)
    faceBox.getSize(faceSize)
    // Looked down at, a level disc is as wide as its longer side across the plate.
    return { radius: Math.max(faceSize.x, faceSize.z) / 2 }
  }

  /**
   * Points the camera straight down at the screen (Jack, 11 Nov: the screen
   * sits flat on the base), the front of the printer at the bottom as the
   * top-down view has it, close enough for the disc to fill SCREEN_FILL of
   * the stage's shorter side. False if this model hasn't a screen.
   */
  function aimAtScreen (): boolean {
    return SCREEN_FLY_SIDE_ON ? aimAtScreenSideOn() : aimAtScreenFromAbove()
  }

  /**
   * The 10 Nov flight (develop before KAN-2098): square-on to the screen, from the side of the machine it is on, level with
   * it, close enough for it to fill SCREEN_FILL of the stage. False if this model hasn't a screen.
   */
  function aimAtScreenSideOn (): boolean {
    const meshes = partMeshes(rig.root, 'screen')
    if (!meshes.length) return false
    const b = new THREE.Box3()
    for (const m of meshes) b.expandByObject(m)
    b.getCenter(zoomPoint)
    const out = zoomPoint.clone().sub(box.getCenter(new THREE.Vector3()))
    const size = b.getSize(new THREE.Vector3())
    const halfFov = THREE.MathUtils.degToRad(camera.fov) / 2
    zoomDistance = Math.max(size.x, size.y, size.z) / 2 / SCREEN_FILL / Math.tan(halfFov)
    // Turned the short way round to face it, and level with it.
    const theta = Math.atan2(out.x, out.z)
    const turn = Math.atan2(Math.sin(theta - view.goalTheta), Math.cos(theta - view.goalTheta))
    view.goalTheta += turn
    view.goalPhi = Math.min(PHI_RANGE[1], Math.max(PHI_RANGE[0], Math.PI / 2))
    return true
  }

  function aimAtScreenFromAbove (): boolean {
    const measured = measureScreen()
    if (!measured) return false
    const halfFov = THREE.MathUtils.degToRad(camera.fov) / 2
    const share = SCREEN_FILL * Math.min(1, (width || 1) / (height || 1))
    zoomDistance = measured.radius / share / Math.tan(halfFov)
    // Turned the short way round to the top view's own heading, and straight down.
    const turn = Math.atan2(Math.sin(0 - view.goalTheta), Math.cos(0 - view.goalTheta))
    view.goalTheta += turn
    view.goalPhi = TOP_PHI
    return true
  }

  /** The lean the focus asks for now, from where the person has the camera. */
  function aimLean () {
    if (!focus?.lean || viewMode !== 'free') {
      leanGoal = { ...NO_LEAN }
      return
    }
    leanGoal = focus.centred ? leanToward(focusPoint, box.getCenter(new THREE.Vector3()), view.goalTheta, view.goalPhi) : { ...NO_LEAN }
  }

  const restyle = () => {
    const colours = stageColours(canvas)
    if (width && height) {
      const old = scene.background as THREE.Texture | null
      scene.background = stageBackdrop(width, height, colours)
      old?.dispose()
    }
    // A darker stage needs a darker shadow to show one at all.
    const { l } = new THREE.Color(colours[1]).getHSL({ h: 0, s: 0, l: 0 })
    shadowMaterial.opacity = 0.16 + (1 - l) * 0.22
  }

  /** The knob on the base: the node, its rest pose, how far it is turned and pushed in, and where each is going. The picture only. */
  let knobNode: THREE.Object3D | null | undefined
  const knobRest = { quaternion: new THREE.Quaternion(), position: new THREE.Vector3() }
  const knobTurn = new THREE.Quaternion()
  const knobAxis = new THREE.Vector3(0, 1, 0)
  let knobAngle = 0
  let knobAimed = 0
  let knobIn = 0
  let knobPushed = 0
  let knobPushedAt = 0
  /** Presses so far, and the deepest the knob has gone in (mm), for the marks. */
  let knobPresses = 0
  let knobPeak = 0
  const knobPressDir = new THREE.Vector3(0, 0, -1)

  /**
   * The knob is a plain disc from above, so a turn would not show: a small light tick on its face turns with it (the
   * picture's own, not the asset's; an overlay, so it is never picked or lit as a part).
   */
  function markKnob (node: THREE.Object3D) {
    let mesh: THREE.Mesh | null = null
    node.traverse(o => { if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh })
    const m = mesh as THREE.Mesh | null
    if (!m) return
    m.geometry.computeBoundingBox()
    const bb = m.geometry.boundingBox as THREE.Box3
    const r = Math.min(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2
    if (!(r > 0)) return
    const centre = bb.getCenter(new THREE.Vector3())
    const tick = new THREE.Mesh(new THREE.BoxGeometry(r * 0.1, r * 0.06, r * 0.42), new THREE.MeshBasicMaterial({ color: 0x80d6d1 }))
    tick.name = 'knobTick'
    tick.position.set(centre.x, bb.max.y + r * 0.03, centre.z + r * 0.62)
    tick.userData.partOverlay = true
    tick.raycast = () => {}
    m.add(tick)
  }

  /** The GLB models only the arc of the wheel that stands proud of the case; swap it for a whole wheel so a long turn never shows a gap. */
  let knobArc = 0
  function wholeKnob (node: THREE.Object3D) {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh) return
    const { radius, y0, y1 } = measureKnobArc(mesh.geometry)
    if (!(radius > 0) || !(y1 > y0)) return
    const whole = buildKnobWheelGeometry(radius, y0, y1)
    mesh.geometry.dispose()
    mesh.geometry = whole
    knobArc = knobArcDegrees(whole)
  }

  /** The outermost point of the wheel's rim, as drawn: the part that is not under the live screen. */
  function knobRimPx (): { x: number, y: number } {
    const mesh = knobNode as THREE.Mesh
    mesh.geometry.computeBoundingBox()
    const bb = mesh.geometry.boundingBox as THREE.Box3
    const v = new THREE.Vector3(0, (bb.min.y + bb.max.y) / 2, bb.max.z - 1).applyMatrix4(mesh.matrixWorld).project(camera)
    return { x: Math.round((v.x + 1) / 2 * width), y: Math.round((1 - v.y) / 2 * height) }
  }

  /** Where the filament's end and the wall hole it goes into are drawn (the accurate model), in CSS pixels from the canvas's top left. */
  let strandEnd: THREE.Object3D | null | undefined
  let strandHole: THREE.Object3D | null = null
  function strandPx (): DrawnState['strand'] {
    if (rig.kind !== 'accurate') return null
    if (strandEnd === undefined) {
      strandEnd = rig.root.getObjectByName('M1_FilamentEnd') ?? null
      strandHole = rig.root.getObjectByName('M1_FilamentHole') ?? null
    }
    if (!strandEnd || !strandHole) return null
    const px = (o: THREE.Object3D) => {
      const v = o.getWorldPosition(new THREE.Vector3()).project(camera)
      return { x: Math.round((v.x + 1) / 2 * width), y: Math.round((1 - v.y) / 2 * height) }
    }
    return { ...px(strandEnd), hole: px(strandHole) }
  }

  /** Where the knob is drawn, in CSS pixels from the canvas's top left. */
  function knobPx (): { x: number, y: number } {
    const v = (knobNode as THREE.Object3D).getWorldPosition(new THREE.Vector3()).project(camera)
    return { x: Math.round((v.x + 1) / 2 * width), y: Math.round((1 - v.y) / 2 * height) }
  }

  /** Eases the knob to where it is asked to be; whether it is still on its way (so the stage keeps drawing only until it settles). */
  function stepKnob (now: number): boolean {
    if (knobNode === undefined) {
      knobNode = rig.root.getObjectByName('M1_Knob') ?? null
      if (knobNode) {
        wholeKnob(knobNode)
        knobRest.quaternion.copy(knobNode.quaternion)
        knobRest.position.copy(knobNode.position)
        markKnob(knobNode)
      }
    }
    const node = knobNode
    if (!node) return false
    const animate = liveRenderOptions(width).animate
    // A press goes in and out by the clock (not per frame), so a slow frame still shows it.
    const elapsed = now - knobPushedAt
    if (knobPushed && elapsed >= KNOB_PRESS_MS) knobPushed = 0
    knobIn = knobPushed ? (animate ? knobPressDepth(elapsed) : 1) : 0
    knobAngle += (knobAimed - knobAngle) * (animate ? 0.35 : 1)
    const settled = Math.abs(knobAimed - knobAngle) < 1e-3
    if (settled) knobAngle = knobAimed
    // Spins on its own Y (a whole turn looks the same, so only the part of a turn is drawn), pushed in toward the case, which is -Z (the arc stood out on +Z).
    node.quaternion.copy(knobRest.quaternion).multiply(knobTurn.setFromAxisAngle(knobAxis, knobDrawAngle(knobAngle)))
    node.position.copy(knobRest.position).addScaledVector(knobPressDir.clone().applyQuaternion(knobRest.quaternion), knobIn * KNOB_PRESS_MM)
    knobPeak = Math.max(knobPeak, knobIn * KNOB_PRESS_MM)
    node.updateMatrixWorld(true)
    return !settled || knobPushed > 0
  }

  let sync: LiveSync | null = null
  let lastPlacement = ''
  /** What is drawn of the head and the bed: moves toward the printer's place, never jumps (and keeps its place while unknown). */
  const smoother = new PlacementSmoother()
  /** The filament's colour as last given: a model adopted after it came (the GLB loads after the page sets it) wears it too. */
  let colourShown: number | null = null
  /** What the screen and the strips last showed, so the printer's unchanged reports draw nothing. */
  let lastScreen = ''
  /** The sync's crossfade count last drawn: with reduced motion a change is shown by fading, not moving. */
  let lastCrossfade = -1
  let lastLeds = ''
  /** The screen and the strips as last given, for a model adopted after they came (the GLB loads after the page sets them). */
  let screenShown: ScreenState | null = null
  let ledsShown: [LedStrip, LedStrip] | null = null
  /** The strips' own pixels, when the printer reports them; else the light's switch alone. */
  let strips: { lit: boolean } | null = null
  let lastDraw = 0
  let drawnAccessories: AccessoryFrame | null = null
  let dragging = false
  let ready = false
  let disposed = false

  /** Brings the trace's new lines to the GPU: only those added since the last frame, unless older ones changed. */
  function showTrace () {
    const trace = sync?.trace
    if (!trace) return
    if (!traceAttribute) {
      traceAttribute = new THREE.BufferAttribute(trace.positions, 3).setUsage(THREE.DynamicDrawUsage)
      traceGeometry.setAttribute('position', traceAttribute)
    }
    if (traceShown.trace === trace && traceShown.version === trace.version && traceShown.count === trace.count) return
    traceAttribute.clearUpdateRanges()
    if (traceShown.trace === trace && traceShown.version === trace.version && trace.count > traceShown.count) {
      traceAttribute.addUpdateRange(traceShown.count * 6, (trace.count - traceShown.count) * 6)
    }
    traceAttribute.needsUpdate = true
    traceGeometry.setDrawRange(0, trace.count * 2)
    Object.assign(traceShown, { trace, version: trace.version, count: trace.count })
  }

  /**
   * The toolhead and the rail fade clear while the camera looks at the panel, and come back after (KAN-5984). With
   * reduced motion (or animations off) they switch at once. `fade` false is for a model just adopted: it takes the view's state with no fade.
   */
  function showPanelView (fade = true) {
    rig.panelView?.set(viewMode === 'screen', performance.now(), fade && liveRenderOptions(width).animate)
    invalidate()
  }

  /** Puts everything where the printer has it now; whether it is still moving. */
  function follow (now: number): boolean {
    if (!sync) return false
    const f = sync.frame(now)
    const accessories = f.accessories
    if (accessories.crossfade !== lastCrossfade) {
      if (lastCrossfade !== -1 && lastDraw) crossfade()
      lastCrossfade = accessories.crossfade
    }
    rig.setSpool(accessories.spool)
    const target = rig.place(f.pose)
    const placement = smoother.step(target, { headX: f.pose.x !== null, headZ: f.pose.y !== null, z: f.pose.z !== null }, now)
    const unknown = f.pose.x === null || f.pose.y === null || f.pose.z === null
    // Marked while the place is unknown (not homed): the part sits where it was last drawn. Never dimmed (KAN-5982).
    const placeState = unknown ? 'unknown' : 'known'
    if (canvas.dataset.place !== placeState) canvas.dataset.place = placeState
    const { x: poseX, y: poseY } = f.pose
    nozzleKnown = rig.kind === 'accurate' && poseX !== null && poseY !== null
    if (nozzleKnown) {
      // The marker follows the drawn (smoothed) head, not the raw pose, so it glides with the model and stops at its end stops.
      const w = placementToNozzle(placement)
      nozzleAt.set(w.x, w.y, w.z)
    }
    const led = strips ? strips.lit : f.pose.led
    const placed = `${placement.headX.toFixed(5)},${placement.headZ.toFixed(5)},${placement.z.toFixed(5)},${led}`
    if (placed !== lastPlacement) {
      lastPlacement = placed
      rig.show(placement, led)
    }
    if (print && toolpath) print.geometry.setDrawRange(0, Math.min(f.printDone, toolpath.count) * 2)
    nib.visible = !!f.nib
    if (f.nib) {
      nibPositions.set([...f.nib[0], ...f.nib[1]])
      nibGeometry.attributes.position.needsUpdate = true
    }
    showTrace()
    rig.apply(accessories, f.partGone)
    drawnAccessories = accessories
    const fading = rig.panelView?.step(now) ?? false
    return f.moving || accessories.animating || smoother.moving || fading
  }

  /**
   * Reduced motion: the stage as it was, laid over the canvas and faded out
   * as the new state is drawn under it. Read straight after drawing, while
   * the WebGL canvas still holds the frame.
   */
  function crossfade () {
    const parent = canvas.parentElement
    if (!parent || !width || !height) return
    renderer.render(scene, camera)
    const still = document.createElement('canvas')
    still.width = canvas.width
    still.height = canvas.height
    still.getContext('2d')?.drawImage(canvas, 0, 0)
    Object.assign(still.style, {
      position: 'absolute',
      left: `${canvas.offsetLeft}px`,
      top: `${canvas.offsetTop}px`,
      width: `${canvas.clientWidth}px`,
      height: `${canvas.clientHeight}px`,
      pointerEvents: 'none',
      transition: `opacity ${CROSSFADE_MS}ms ease`
    })
    parent.insertBefore(still, canvas.nextSibling)
    requestAnimationFrame(() => requestAnimationFrame(() => { still.style.opacity = '0' }))
    window.setTimeout(() => still.remove(), CROSSFADE_MS + 120)
  }

  /** Sizes the marks: a new one swells and settles. Whether one still is. */
  function pulseTaps (now: number): boolean {
    let pulsing = false
    const animate = liveRenderOptions(width).animate
    taps.forEach((t, i) => {
      const age = now - (tapSeen.get(tapKey(t)) ?? 0)
      const swell = age < PULSE_MS && animate ? 1 + 1.4 * Math.sin(Math.PI * age / PULSE_MS) : 1
      if (age < PULSE_MS && animate) pulsing = true
      tapMatrix.makeScale(swell, swell, swell).setPosition(t.x, t.y, 0)
      tapMarks.setMatrixAt(i, tapMatrix)
    })
    tapMarks.instanceMatrix.needsUpdate = true
    return pulsing
  }

  const watch = new FrameWatch()
  let cheapGlass = false
  /** Off when the page pins the real glass (?m1glass=real), so a measurement isn't changed under it. */
  let autoCheap = true
  /** The glass plate goes plain on a small or weak screen, or once the frames come slowly. */
  function cheapenGlass (why: string) {
    if (cheapGlass) return
    cheapGlass = true
    rig.useCheapGlass()
    performance.mark(`m1:cheap-glass:${why}`)
  }

  /** Whether the last frame asked for this one, so the time between them is the frame's own. */
  let chained = false
  const budget = new FrameBudget()
  /** When the frame before began and ended, for the time between them. */
  let drawnFrom = 0
  let drawnTo = 0
  /** The page's long tasks since the frame before; null where the browser cannot say. */
  let longTasks: LongTask[] | null = null
  let taskWatch: PerformanceObserver | null = null
  const keepTasks = (entries: LongTask[]) => { longTasks = (longTasks ?? []).concat(entries).slice(-20) }
  try {
    if (PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      taskWatch = new PerformanceObserver(list => keepTasks(list.getEntries()))
      taskWatch.observe({ type: 'longtask' })
      longTasks = []
    }
  } catch {}
  const onShown = () => {
    if (!document.hidden) budget.shown(performance.now())
  }
  document.addEventListener('visibilitychange', onShown)
  /** The accurate model has proved too slow: the simple one takes its place once nothing is pointed at or looked into. */
  let swapWanted = false
  let swapping = false
  let holdTimer = 0

  /** Looks again shortly: a stop is being sent, and nothing moves meanwhile. */
  function holdForStop () {
    if (holdTimer) return
    holdTimer = window.setTimeout(() => {
      holdTimer = 0
      invalidate()
    }, HOLD_MS)
  }

  /** Over the frame budget: no more camera moves this session, and the simple model. */
  function tooSlow () {
    markSlow()
    performance.mark('m1:slow')
    flight = null
    view.theta = view.goalTheta
    view.phi = view.goalPhi
    swapWanted = rig.kind === 'accurate'
    invalidate()
  }

  const maySwap = () => !disposed && rig.kind === 'accurate' && viewMode === 'free' && !focus && !dragging

  async function swapToSimple () {
    if (!swapWanted || swapping || !maySwap()) return
    swapping = true
    try {
      await step()
      if (!maySwap()) return
      const next = buildSimpleRig()
      scene.remove(next.root)
      await step()
      // Not wanted after all: it was never drawn, so it is only dropped.
      if (!maySwap()) return
      swapWanted = false
      adopt(next)
    } finally {
      swapping = false
    }
  }

  /** The simple model, when it is wanted; if putting it in fails, the accurate one stays on the stage as it was. */
  function trySimple () {
    swapToSimple().catch(e => console.warn('[m1] the simple model could not be put in; the accurate one stays', e))
  }

  function draw () {
    if (disposed || !gate.open || !ready || !width || !height) {
      chained = false
      return
    }
    if (stopBusy()) {
      chained = false
      holdForStop()
      return
    }
    const now = performance.now()
    if (!dragging && now - lastDraw < FRAME_MS - 4) {
      loop.invalidate()
      return
    }
    const jump = override !== 'accurate' && isSlow()
    const d = liveRenderOptions(width).animate && !jump ? 0.25 : 1
    const ease = jump ? 1 : LEAN_EASE
    view.theta += (view.goalTheta - view.theta) * d
    view.phi += (view.goalPhi - view.phi) * d
    if (dragging) aimLean()
    lean.theta += (leanGoal.theta - lean.theta) * ease
    lean.phi += (leanGoal.phi - lean.phi) * ease
    lean.closer += (leanGoal.closer - lean.closer) * ease
    if (flight) {
      const t = Math.min(1, (now - flight.at) / FLIGHT_MS)
      const e = 1 - (1 - t) ** 3
      view.theta = flight.theta + (view.goalTheta - flight.theta) * e
      view.phi = flight.phi + (view.goalPhi - flight.phi) * e
      zoom = flight.zoom + (zoomGoal - flight.zoom) * e
      if (t === 1) flight = null
    } else {
      zoom = zoomGoal
    }
    const moving = follow(now)
    const pulsing = pulseTaps(now)
    // Fitted afresh each frame, so the machine keeps filling the stage as it turns.
    refit()
    const panning = followHead()
    const knobMoving = stepKnob(now)
    const first = !lastDraw
    const rendering = performance.now()
    renderer.render(scene, camera)
    const renderMs = performance.now() - rendering
    if (first) performance.mark('m1:first-frame')
    if (taskWatch) keepTasks(taskWatch.takeRecords())
    const gap = chained && drawnFrom ? now - drawnFrom : 0
    const busy = !longTasks || otherWork(longTasks, drawnFrom, drawnTo)
    if (longTasks) longTasks = []
    if (override !== 'accurate' && !jump && budget.frame({ at: now, renderMs, gap, busy, hidden: document.hidden })) tooSlow()
    drawnFrom = now
    lastDraw = now
    if (autoCheap && rig.kind === 'accurate' && !cheapGlass) {
      watch.push(now)
      if (watch.slow) cheapenGlass('slow')
    }
    viewer.onFrame?.()
    viewer.onDraw?.({ model: rig.kind, accessories: drawnAccessories, ...rig.fittings(), headSee: rig.panelView?.level() ?? null, nozzle: nozzlePx, phi: view.phi, knob: knobNode ? { angle: knobAngle, pushed: knobIn > 0.5, ...knobPx(), rim: knobRimPx(), presses: knobPresses, peak: knobPeak, arc: knobArc } : null, strand: strandPx() })
    const turning = Math.abs(view.goalTheta - view.theta) > 1e-3 || Math.abs(view.goalPhi - view.phi) > 1e-3 ||
      Math.abs(leanGoal.theta - lean.theta) > 1e-4 || Math.abs(leanGoal.phi - lean.phi) > 1e-4 || Math.abs(leanGoal.closer - lean.closer) > 1e-3 ||
      !!flight
    chained = moving || pulsing || turning || panning || knobMoving
    if (chained) invalidate()
    drawnTo = performance.now()
    trySimple()
  }

  /** Asks for a frame. */
  function invalidate () {
    loop.invalidate()
  }

  // Frames are asked for only while the gate is open, and the one in flight is cancelled when it shuts.
  const loop = createFrameLoop(draw)
  // Draws only while switched on, the tab is visible and the canvas is on screen.
  const gate = createRenderGate(canvas, open => {
    chained = false
    loop.setOpen(open)
  })

  const viewer: M1Viewer = {
    onFrame: null,
    onDraw: null,
    follow (next) {
      sync = next
      lastCrossfade = -1
      traceShown.trace = null
      traceAttribute = null
      invalidate()
    },
    wake: invalidate,
    setPrint (path, colour) {
      colourShown = colour
      partMaterial.color.setHex(colour)
      rig.setColour(colour)
      if (print) {
        print.removeFromParent()
        plated.splice(plated.indexOf(print), 1)
        print.geometry.dispose()
        print = null
      }
      toolpath = path && path.count ? path : null
      if (toolpath) {
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(toolpath.positions, 3))
        geometry.setDrawRange(0, 0)
        print = onPlate(new THREE.LineSegments(geometry, partMaterial))
      }
      invalidate()
    },
    setScreen (screen) {
      // As the model compares them: whole degrees, whole percent.
      const shown = [screen.status, Math.round(screen.progress), Math.round(screen.nozzleTemp), Math.round(screen.nozzleTarget),
        Math.round(screen.bedTemp), Math.round(screen.bedTarget), screen.jobName, screen.connected].join('|')
      if (shown === lastScreen) return
      lastScreen = shown
      screenShown = screen
      rig.setScreen(screen)
      invalidate()
    },
    setLeds (left, right) {
      const shown = JSON.stringify([left, right])
      if (shown === lastLeds) return
      lastLeds = shown
      ledsShown = [left, right]
      strips = left || right ? { lit: stripsLit(left, right) } : null
      rig.setLeds(left, right)
      lastPlacement = ''
      invalidate()
    },
    setTaps (next) {
      const now = performance.now()
      taps = next.slice(-MAX_TAPS)
      const keys = new Set(taps.map(tapKey))
      for (const k of [...tapSeen.keys()]) if (!keys.has(k)) tapSeen.delete(k)
      for (const t of taps) if (!tapSeen.has(tapKey(t))) tapSeen.set(tapKey(t), now)
      const middle = middleHeight(taps)
      taps.forEach((t, i) => tapMarks.setColorAt(i, tapColourOf.setHex(tapColour(t, middle))))
      if (tapMarks.instanceColor) tapMarks.instanceColor.needsUpdate = true
      tapMarks.count = taps.length
      invalidate()
    },
    setActive (on) {
      gate.setActive(on)
    },
    restyle () {
      restyle()
      invalidate()
    },
    setShift (share) {
      shift = share
      invalidate()
    },
    pick (x, y) {
      if (!ready || !width || !height) return null
      const r = canvas.getBoundingClientRect()
      const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1)
      // The view offset (the machine centred, then shifted) is part of the camera's projection, so the ray follows it.
      raycaster.setFromCamera(ndc, camera)
      // Only what is drawn: the plate hidden for the top-down view must not catch the ray.
      const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent))
      // Against each part's coarse stand-in, not its full mesh, so a hover is answered on the next frame.
      const targets = PART_IDS.flatMap(id => meshesOf(id)).filter(m => shown(m)).map(proxyOf)
      const hit = raycaster.intersectObjects(targets, false)[0]
      return hit ? partOf((hit.object.userData.pickOf ?? hit.object) as THREE.Object3D) : null
    },
    setFocus (part, mode, leanIn) {
      const same = focus?.part === part && focus?.mode === mode && focus?.lean === leanIn
      if (same) return
      const moved = focus?.part !== part
      focus = part ? { part, mode, lean: leanIn, centred: moved ? !!partCentre(part, focusPoint) : !!focus?.centred } : null
      if (part) light.light(meshesOf(part), mode)
      else light.clear()
      aimLean()
      invalidate()
      trySimple()
    },
    get accurate () {
      return rig.kind === 'accurate'
    },
    setView (mode) {
      if (mode === viewMode) return
      const from = { at: performance.now(), theta: view.theta, phi: view.phi, zoom }
      if (mode === 'screen' && !aimAtScreen()) return
      if (viewMode === 'free') freeView = { theta: view.goalTheta, phi: view.goalPhi }
      if (mode === 'top') {
        view.goalTheta = 0
        view.goalPhi = TOP_PHI
      } else if (mode === 'free') {
        view.goalTheta = freeView.theta
        view.goalPhi = freeView.phi
      }
      zoomGoal = mode === 'screen' ? 1 : 0
      // On graphics that have proved slow the camera is there at once.
      const jump = override !== 'accurate' && isSlow()
      flight = !jump && (mode === 'screen' || viewMode === 'screen') ? from : null
      if (jump) {
        view.theta = view.goalTheta
        view.phi = view.goalPhi
      }
      viewMode = mode
      showPanelView()
      showPlate(mode === 'free')
      aimLean()
      invalidate()
      trySimple()
    },
    setOrbit (on) {
      orbit = on
    },
    holdPan (on) {
      if (panHeld === on) return
      panHeld = on
      invalidate()
    },
    screenCircle () {
      // Only the flight from above lays the live screen on the model's disc; side-on, the screen opens as an overlay.
      if (SCREEN_FLY_SIDE_ON) return null
      const measured = width && height && zoomDistance > 0 ? measureScreen() : null
      if (!measured) return null
      const { radius } = measured
      const halfFov = THREE.MathUtils.degToRad(camera.fov) / 2
      // Where the disc ends up once the camera has flown in: the stage's middle (less the shift), as wide as the camera's distance makes it.
      return {
        x: width / 2 - shift * width,
        y: height / 2,
        r: radius / (zoomDistance * Math.tan(halfFov)) * (height / 2)
      }
    },
    knobAt (x, y) {
      const node = named('M1_Knob')
      if (!node || !ready || !width || !height) return false
      const ray = rayAt(x, y)
      return !!ray && raycaster.intersectObject(node, true).length > 0
    },
    turnKnob (detents) {
      if (!named('M1_Knob')) return false
      knobAimed = knobGoal(knobAimed, detents)
      invalidate()
      return true
    },
    pressKnob () {
      if (!named('M1_Knob')) return false
      knobPushed = 1
      knobPushedAt = performance.now()
      knobPresses++
      invalidate()
      return true
    },
    project (p) {
      if (!width || !height) return null
      const v = new THREE.Vector3(p.x, p.y, p.z).project(camera)
      return { x: (v.x + 1) / 2 * width, y: (1 - v.y) / 2 * height }
    },
    onLevel (x, y, planeY) {
      const ray = rayAt(x, y)
      const hit = ray?.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY), new THREE.Vector3())
      return hit ? { x: hit.x, y: hit.y, z: hit.z } : null
    },
    onUpright (x, y, through) {
      const ray = rayAt(x, y)
      if (!ray) return null
      const facing = camera.getWorldDirection(new THREE.Vector3()).setY(0)
      if (facing.lengthSq() < 1e-6) return null
      facing.normalize()
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(facing, new THREE.Vector3(through.x, through.y, through.z))
      const hit = ray.intersectPlane(plane, new THREE.Vector3())
      return hit ? { x: hit.x, y: hit.y, z: hit.z } : null
    },
    anchor (part) {
      if (!width || !height) return null
      // Measured as drawn now, so a line to a moving head follows it; only the hose (skinned, costly to measure) uses its measure from when it was pointed at.
      const p = part === 'filament' && focus?.part === part && focus.centred ? focusPoint.clone() : partCentre(part, new THREE.Vector3())
      if (!p) return null
      p.project(camera)
      return { x: (p.x + 1) / 2 * width, y: (1 - p.y) / 2 * height }
    },
    dispose () {
      disposed = true
      loop.stop()
      clearTimeout(holdTimer)
      clearTimeout(resizeTimer)
      taskWatch?.disconnect()
      document.removeEventListener('visibilitychange', onShown)
      light.dispose()
      gate.dispose()
      resize.disconnect()
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('dblclick', onReset)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      // The trace's array is the printer's sync's, kept for the next view; only its GPU copy goes.
      disposeTree(scene)
      warm?.dispose()
      env?.dispose()
      ;(scene.background as THREE.Texture | null)?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }

  let resizeTimer = 0
  const onResize = () => {
    clearTimeout(resizeTimer)
    if (disposed) return
    // Resizing empties the canvas, so it too waits for a stop to be sent.
    if (stopBusy()) {
      resizeTimer = window.setTimeout(onResize, HOLD_MS)
      return
    }
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (!w || !h || (w === width && h === height)) return
    width = w
    height = h
    renderer.setPixelRatio(bare ? 1 : liveRenderOptions(w).pixelRatio)
    renderer.setSize(w, h, false)
    restyle()
    // Drawn at once, in this very frame: setSize empties the canvas, so waiting for the next animation frame lets the
    // browser show one blank (white) frame of the stage between (KAN-5983).
    if (lastDraw) lastDraw = Number.NEGATIVE_INFINITY
    draw()
    invalidate()
  }
  const resize = new ResizeObserver(onResize)
  resize.observe(canvas)

  // Every shader is built before the first frame, a few at a time and off the
  // main thread where the browser can, so the page doesn't freeze while they
  // compile. The glass has no transmission pass (glass-material.ts), so each is built once.
  // Only the shadow pass's few are left to the first frame.
  scene.background = stageBackdrop(64, 64, stageColours(canvas))

  /** Counts the models put on the stage, so work for a replaced one stops. */
  let adopted = 0

  /** The stand-ins that hold the model's programs (warm-shaders.ts). */
  let warm: WarmShaders | null = null

  /** Sends a model's textures up and builds its shaders a slice at a time, then lets it be drawn. */
  async function prepare (next: Rig, turn: number) {
    const current = () => !disposed && turn === adopted
    const pause = pacer(current)
    const textures = new Set<THREE.Texture>()
    next.root.traverse(o => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      for (const m of ([] as THREE.Material[]).concat(mesh.material)) {
        for (const value of Object.values(m)) {
          if (value instanceof THREE.Texture && !value.isRenderTargetTexture && value.image) textures.add(value)
        }
      }
    })
    try {
      for (const texture of textures) {
        if (!await pause()) return
        renderer.initTexture(texture)
      }
      if (!await pause()) return
      // The knob is made whole, and marked, before its shaders are asked for.
      stepKnob(performance.now())
      warm?.dispose()
      warm = warmShaders(renderer, scene, camera)
      // Not drawn before the programs are ready (a first frame would finish the build in one piece); far too slow, the simple model.
      const built = await buildShaders(warm.jobs, linksInBackground(renderer, software), {
        pause,
        giveUpMs: next.kind === 'accurate' ? undefined : SIMPLE_GIVE_UP_MS,
        programs: () => renderer.info.programs ?? [],
        lost: () => renderer.getContext().isContextLost()
      })
      if (built === 'gone') return
      // The simple model has nothing simpler to give way to: after its longer wait it is drawn as it is.
      if (built === 'slow' && next.kind === 'accurate') {
        if (!current()) return
        console.warn('[m1] the accurate model\'s shaders were not ready in time; using the simple one')
        markSlow()
        performance.mark('m1:slow-shaders')
        adopt(buildSimpleRig())
        return
      }
    } catch (error) {
      console.warn('[m1] the shaders could not be built ahead; the first frame builds what is left', error)
      warm?.dispose()
      warm = null
    }
    if (!current()) return
    performance.mark('m1:compiled')
    ready = true
    invalidate()
  }

  /** Puts a model on the stage: the print moves onto its plate, the stage is fitted to it, its shaders are built; then it can be drawn. */
  function adopt (next: Rig) {
    if (disposed) return
    const old = rig
    light.clear()
    focus = null
    leanGoal = { ...NO_LEAN }
    if (viewMode === 'top') {
      viewMode = 'free'
      view.goalTheta = freeView.theta
      view.goalPhi = freeView.phi
    }
    rig = next
    if (next.kind === 'simple') {
      // The accurate model draws the print opaque (accurateRig); the simple one fades it.
      partMaterial.transparent = tapMaterial.transparent = true
      partMaterial.needsUpdate = tapMaterial.needsUpdate = true
    }
    budget.reset()
    knobArc = 0
    partsOf = new Map()
    proxies = new Map()
    nodes = new Map()
    if (next.root.parent !== scene) scene.add(next.root)
    for (const o of plated) {
      o.matrix.copy(next.printFrame)
      next.cargo.add(o)
    }
    if (old !== next) {
      scene.remove(old.root)
      disposeTree(old.root)
    }
    if (next.kind === 'accurate') {
      const glass = glassChoice(modelSettings.glass, glassOverride())
      if (glass !== 'auto') autoCheap = false
      if (glass === 'plain') cheapenGlass('forced')
      else if (glass === 'auto' && wantsCheapGlass({
        width: canvas.clientWidth || window.innerWidth,
        cores: navigator.hardwareConcurrency,
        memory: (navigator as unknown as { deviceMemory?: number }).deviceMemory,
        saveData: (navigator as unknown as { connection?: { saveData?: boolean } }).connection?.saveData
      })) cheapenGlass('device')
    }
    showPanelView(false)
    lastPlacement = ''
    knobNode = undefined
    strandEnd = undefined
    nozzleKnown = false
    if (colourShown !== null) next.setColour(colourShown)
    if (screenShown) next.setScreen(screenShown)
    if (ledsShown) next.setLeds(...ledsShown)
    // Posed once so the box is the machine's; the follower puts it where the printer is on the first frame.
    next.show(next.place({ x: null, y: null, z: null, led: false, progress: 0 }), false)
    onBox.copy(shownBox(next.root))
    // The shadow falls on the floor the machine stands on. The accurate model's origin is the plate's
    // top, about 155 mm above its feet: a floor at 0 sliced through the box and printed the shadow on it.
    const feet = next.kind === 'accurate' ? next.root.getObjectByName('M1_Base') : null
    ground.position.y = (feet ? shownBox(feet).min.y : 0) - 0.4
    offBox.copy(onBox).union(next.plateOffBox.isEmpty() ? onBox : next.plateOffBox)
    box.copy(onBox)
    performance.mark('m1:built')
    refit()
    frame()
    ready = false
    const turn = ++adopted
    prepare(next, turn).catch(e => {
      console.warn('[m1] the model could not be prepared; the first frame builds the rest', e)
      // Never left blank: the model is drawn as it is.
      if (!disposed && turn === adopted) {
        ready = true
        invalidate()
      }
    })
  }

  /** The accurate model if the GLB loads, the simple one if it can't (or if the page asks for it). */
  async function chooseModel () {
    const options = liveRenderOptions(canvas.clientWidth)
    await step()
    if (disposed) return
    await ensureEnv()
    await step()
    if (disposed) return
    if (!wantsSimple(override, software, isSlow()) && options.model === 'accurate') {
      try {
        // Behind dynamic imports, so neither the loader nor the 3 MB asset is in the first-load bundle.
        const [{ loadAccurateModel }, { buildAccurateRig }, { default: url }] = await Promise.all([
          import('./accurate/gltf-load'),
          import('./accurate/rig'),
          import('@/assets/m1/m1-accurate.glb?url')
        ])
        let timer = 0
        const timeout = new Promise<never>((_resolve, reject) => {
          if (!options.loadTimeout) return
          timer = window.setTimeout(() => reject(new Error('the accurate M1 took too long to load')), ACCURATE_TIMEOUT_MS)
        })
        const loading = loadAccurateModel(url)
        let timedOut = false
        // A load that loses the race is never used; whatever it later yields is freed.
        loading.then(late => { if (timedOut) disposeTree(late.scene) }, () => {})
        const loaded = await Promise.race([loading, timeout])
          .catch(e => { timedOut = true; throw e })
          .finally(() => clearTimeout(timer))
        if (disposed) {
          disposeTree(loaded.scene)
          return
        }
        await step()
        if (disposed) {
          disposeTree(loaded.scene)
          return
        }
        // The hose's and belt's bounds a piece at a time, before the rig's own boxes ask for them in one go.
        if (!await skinnedBounds(loaded.scene, pacer(() => !disposed))) {
          disposeTree(loaded.scene)
          return
        }
        const built = buildAccurateRig(loaded.scene as unknown as THREE.Group)
        if (built.missing.length) throw new Error(`the accurate M1 lacks nodes: ${built.missing.join(', ')}`)
        performance.mark('m1:glb-loaded')
        await step()
        if (disposed) {
          disposeTree(built.root)
          return
        }
        adopt(accurateRig(built))
        return
      } catch (e) {
        console.warn('[m1] the accurate model could not be shown; using the simple one', e)
      }
    }
    await step()
    if (disposed) return
    const simple = buildSimpleRig()
    scene.remove(simple.root)
    await step()
    if (!disposed) adopt(simple)
  }
  chooseModel().catch(e => console.warn('[m1] no model could be shown', e))

  // A mouse drag turns the machine; a double click puts it back.
  let drag: { x: number, y: number } | null = null
  function onDown (e: PointerEvent) {
    if (!orbit || e.pointerType === 'touch' || e.button !== 0) return
    drag = { x: e.clientX, y: e.clientY }
    dragging = true
    canvas.setPointerCapture(e.pointerId)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp, { once: true })
    canvas.addEventListener('pointercancel', onUp, { once: true })
  }
  function onMove (e: PointerEvent) {
    if (!drag) return
    view.goalTheta -= (e.clientX - drag.x) * 0.0062
    view.goalPhi = Math.min(PHI_RANGE[1], Math.max(PHI_RANGE[0], view.goalPhi - (e.clientY - drag.y) * 0.0056))
    drag = { x: e.clientX, y: e.clientY }
    invalidate()
  }
  function onUp () {
    drag = null
    dragging = false
    canvas.removeEventListener('pointermove', onMove)
    trySimple()
  }
  function onReset () {
    if (viewMode === 'top') return
    view.goalTheta = VIEW.theta
    view.goalPhi = VIEW.phi
    invalidate()
  }
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('dblclick', onReset)

  // A lost GL context (GPU reset, too many contexts) must not leave a frozen canvas:
  // stop drawing (the loop's draw() sees ready=false) while it is gone; on restore, the simple model (cheap, no GPU state to rebuild) takes over.
  function onContextLost (e: Event) {
    e.preventDefault()
    ready = false
  }
  function onContextRestored () {
    if (disposed) return
    renderer.resetState()
    ready = false
    // A studio still being made for the lost context is let end first, and made again if it came to nothing.
    ;(making ?? Promise.resolve()).then(ensureEnv).then(() => { if (!disposed) adopt(buildSimpleRig()) }, e => console.warn('[m1] no model could be shown', e))
  }
  canvas.addEventListener('webglcontextlost', onContextLost)
  canvas.addEventListener('webglcontextrestored', onContextRestored)

  return viewer
}
