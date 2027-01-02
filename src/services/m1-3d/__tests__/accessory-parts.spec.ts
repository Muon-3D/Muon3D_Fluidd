import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { buildAccessories } from '../accessory-parts'
import { PLATE_RETURN_PRINT_MS, type AccessoryFrame } from '../accessory-motion'

const ORIGINAL_DIM = { ...(window as any).M1.DIM }

/**
 * A fake M1 model with the userData buildAccessories reads, built from plain
 * THREE objects (no WebGL: geometries, matrices and box maths only). The
 * hose's original solver is a mock that records the ends it is handed, and
 * the hose frames texture is four frames running +X 100 apart, so a ring at
 * hose-progress s sits at a known x.
 */
function makeRig (withMast = true) {
  const solveCalls: Array<[THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]> = []
  const solve = vi.fn((A: THREE.Vector3, dA: THREE.Vector3, B: THREE.Vector3, dB: THREE.Vector3) => {
    solveCalls.push([A.clone(), dA.clone(), B.clone(), dB.clone()])
  })

  const dim = (window as any).M1.DIM
  dim.R = 100 * Math.SQRT2
  dim.deckY = 50
  dim.screenR = 26
  dim.bedTravel = 100

  const model = new THREE.Group() as any
  const bedLift = new THREE.Group()
  bedLift.name = 'bedLift'
  model.add(bedLift)
  const bed = new THREE.Group()
  bedLift.add(bed)
  const glass = new THREE.Mesh(new THREE.BoxGeometry(200, 4, 180), new THREE.MeshBasicMaterial())
  glass.position.set(5, 2, 7)
  bed.add(glass)
  const rim = new THREE.Mesh(new THREE.BoxGeometry(210, 2, 190), new THREE.MeshBasicMaterial())
  rim.position.set(5, 1, 7)
  bed.add(rim)
  const glassDecal = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshBasicMaterial())
  bed.add(glassDecal)
  bed.userData = { glass, rim, glassDecal }

  const framesData = new Float32Array(4 * 12)
  for (let i = 0; i < 4; i++) {
    framesData[i * 12] = i * 100
    framesData[i * 12 + 4] = 1
  }
  const conduitMat: any = new THREE.MeshBasicMaterial()
  conduitMat.hoseFrames = { image: { height: 4, data: framesData } }
  const conduit = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), conduitMat)
  conduit.userData.update = solve
  model.add(conduit)

  const pod = new THREE.Group()
  pod.position.set(20, 50, 0)
  pod.userData.bootAnchor = new THREE.Vector3(0, 0, 0)
  pod.userData.bootDir = new THREE.Vector3(1, 0, 0)
  model.add(pod)

  const base = new THREE.Group()
  base.userData.socketAnchor = new THREE.Vector3(-50, 10, -50)
  base.userData.socketDir = new THREE.Vector3(-Math.SQRT1_2, 0, Math.SQRT1_2)
  model.add(base)

  const spool = new THREE.Group()
  spool.position.set(80, 120, -40)
  model.add(spool)
  const display = new THREE.Group()
  display.position.set(-80, 60, 0)
  model.add(display)

  // Tall enough to be the lowest thing in the model, as the mast is on the real one.
  const mast = new THREE.Group()
  mast.name = 'mastYaw'
  mast.position.set(0, 50, -80)
  mast.add(new THREE.Mesh(new THREE.BoxGeometry(20, 200, 20), new THREE.MeshBasicMaterial()))
  if (withMast) model.add(mast)

  model.userData = { bedLift, bed, conduit, pod, base, spool, display, mastYaw: withMast ? mast : undefined }
  const mats: any = {
    rubber: new THREE.MeshStandardMaterial(),
    dark: new THREE.MeshBasicMaterial(),
    filament: new THREE.MeshPhysicalMaterial({ color: 0x111111 })
  }
  const fadeCargo = vi.fn()
  const parts = buildAccessories(model, mats, fadeCargo)

  const find = (pred: (o: any) => boolean) => {
    let found: any
    model.traverse((o: any) => { if (!found && pred(o)) found = o })
    return found as THREE.Mesh
  }
  const connector = find(o => o.isMesh && o.geometry?.type === 'CylinderGeometry' && o.geometry.parameters?.radiusTop === 9.6)
  const strand = find(o => o.isMesh && o.geometry?.type === 'TubeGeometry' && o.geometry.parameters?.tubularSegments === 160)
  const tail = find(o => o.isMesh && o.geometry?.type === 'TubeGeometry' && o.geometry.parameters?.tubularSegments === 24)
  const ring = find(o => o.isMesh && o.geometry?.type === 'TorusGeometry' && o.geometry.parameters?.radius === 10.6)
  const reel = model.getObjectByName('reel') as THREE.Group

  return { model, bedLift, glass, mast, spool, mats, fadeCargo, parts, solve, solveCalls, connector, strand, tail, ring, reel }
}

type Rig = ReturnType<typeof makeRig>

const frameFor = (over: {
  plate?: Partial<AccessoryFrame['plate']>;
  tube?: Partial<AccessoryFrame['tube']>;
  filament?: Partial<AccessoryFrame['filament']>;
  column?: Partial<AccessoryFrame['column']>;
  spool?: boolean;
} = {}): AccessoryFrame => ({
  plate: { on: true, clip: null, t: 1, carriesPrint: false, ...over.plate },
  tube: { attached: true, clip: null, t: 1, unlocking: false, ...over.tube },
  filament: { loaded: false, clip: null, t: 1, autoLoad: 'idle', autoLoadAge: 1_000_000_000, ...over.filament },
  column: { state: 'locked', level: 0, clip: null, ...over.column },
  spool: over.spool ?? true,
  animating: false,
  crossfade: 0
})

describe('buildAccessories', () => {
  let rig: Rig

  beforeEach(() => { rig = makeRig(true) })
  afterEach(() => { Object.assign((window as any).M1.DIM, ORIGINAL_DIM) })

  it('hangs the carrier and cargo off the bed lift and moves the glass into the carrier', () => {
    expect(rig.parts.carrier.name).toBe('plateCarrier')
    expect(rig.parts.cargo.name).toBe('plateCargo')
    expect(rig.parts.carrier.parent).toBe(rig.bedLift)
    expect(rig.parts.cargo.parent).toBe(rig.parts.carrier)
    expect(rig.glass.parent).toBe(rig.parts.carrier)
    expect(rig.parts.carrier.matrixAutoUpdate).toBe(false)
    expect(rig.parts.cargo.matrixAutoUpdate).toBe(false)
  })

  it('the plate off box covers the plate set down on the table and the mast set aside', () => {
    const box = rig.parts.plateOffBox
    // Off the front-right wall: centre at wall * (100 + 16 clearance + 90 half depth).
    const d = 206 / Math.SQRT2
    expect(box.containsPoint(new THREE.Vector3(d, 50, d))).toBe(true)
    // The mast set aside beside the whole model: its box shifted by the aside vector.
    expect(box.min.x).toBeCloseTo(-150, 5)
    expect(box.min.z).toBeCloseTo(-90, 5)
    expect(box.max.x).toBeCloseTo(d + 190 / Math.SQRT2, 3)
    expect(box.max.z).toBeCloseTo(d + 190 / Math.SQRT2, 3)
  })

  describe('the plate', () => {
    it('on the printer with no clip the carrier is the identity and nothing is off', () => {
      rig.parts.apply(frameFor(), false)
      expect(rig.parts.plateOff()).toBe(0)
      const centre = new THREE.Vector3(5, 2, 7).applyMatrix4(rig.parts.carrier.matrix)
      expect(centre.toArray()).toEqual([5, 2, 7])
      expect(rig.parts.cargo.visible).toBe(true)
      expect(rig.parts.cargo.matrix.elements).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
      expect(rig.fadeCargo).toHaveBeenCalledWith(1)
    })

    it('off the printer with no clip the carrier puts the plate centre at the off position, face up', () => {
      rig.parts.apply(frameFor({ plate: { on: false } }), true)
      expect(rig.parts.plateOff()).toBe(1)
      const d = 206 / Math.SQRT2
      const centre = new THREE.Vector3(5, 2, 7).applyMatrix4(rig.parts.carrier.matrix)
      expect(centre.x).toBeCloseTo(d, 4)
      expect(centre.y).toBeCloseTo(2, 4)
      expect(centre.z).toBeCloseTo(d, 4)
      // Face up: the plate's local +Y now points down the world -Y.
      const up = new THREE.Vector3(0, 1, 0).transformDirection(rig.parts.carrier.matrix)
      expect(up.y).toBeCloseTo(-1, 6)
    })

    it('plateOff eases through the remove clip and back through both return clips', () => {
      for (const [t, off] of [[0, 0], [0.5, 0.5], [1, 1]] as const) {
        rig.parts.apply(frameFor({ plate: { clip: 'remove', t } }), false)
        expect(rig.parts.plateOff()).toBeCloseTo(off, 6)
      }
      for (const clip of ['return-print', 'return-empty'] as const) {
        for (const [t, off] of [[0, 1], [0.5, 0.5], [1, 0]] as const) {
          rig.parts.apply(frameFor({ plate: { clip, t, on: false } }), false)
          expect(rig.parts.plateOff()).toBeCloseTo(off, 6)
        }
      }
    })

    it('a part that has gone hides the cargo outside the return-with-print clip', () => {
      rig.parts.apply(frameFor(), true)
      expect(rig.parts.cargo.visible).toBe(false)
      expect(rig.fadeCargo).toHaveBeenLastCalledWith(1)
    })

    it('in return-print the cargo stays until the drop point, then falls, fades and is gone', () => {
      rig.parts.apply(frameFor({ plate: { clip: 'return-print', t: 0.2, on: false } }), true)
      expect(rig.parts.cargo.visible).toBe(true)
      expect(rig.fadeCargo).toHaveBeenLastCalledWith(1)
      expect(rig.parts.cargo.matrix.elements[13]).toBe(0)

      rig.parts.apply(frameFor({ plate: { clip: 'return-print', t: 0.5, on: false } }), true)
      const seconds = (0.5 - 0.33) * PLATE_RETURN_PRINT_MS / 1000
      expect(rig.fadeCargo).toHaveBeenLastCalledWith(1 - seconds * 1000 / 650)
      expect(rig.parts.cargo.visible).toBe(true)
      expect(rig.parts.cargo.matrix.elements[13]).toBeLessThan(-10)

      rig.parts.apply(frameFor({ plate: { clip: 'return-print', t: 0.8, on: false } }), true)
      expect(rig.fadeCargo).toHaveBeenLastCalledWith(0)
      expect(rig.parts.cargo.visible).toBe(false)
    })
  })

  describe('the hose end', () => {
    const bootEnd = new THREE.Vector3(20, 50, 0)

    it('attached and seated, the solver gets the boot mouth, and the connector is hidden', () => {
      rig.parts.apply(frameFor(), false)
      const [end, dir, socket, socketDir] = rig.solveCalls.at(-1)!
      expect(end.toArray()).toEqual(bootEnd.toArray())
      expect(dir.toArray()).toEqual([1, 0, 0])
      expect(socket.toArray()).toEqual([-50, 10, -50])
      expect(socketDir.x).toBeCloseTo(-Math.SQRT1_2, 6)
      expect(rig.connector.visible).toBe(false)
    })

    it('unlocking eases the end 3 mm out of the boot, connector still hidden', () => {
      rig.parts.apply(frameFor({ tube: { unlocking: true } }), false)
      expect(rig.solveCalls.at(-1)![0].toArray()).toEqual([23, 50, 0])
      expect(rig.connector.visible).toBe(false)
    })

    it('detached and at rest, the end lies on the table out from the base socket and the connector shows behind it', () => {
      rig.parts.apply(frameFor({ tube: { attached: false } }), false)
      const [end, dir] = rig.solveCalls.at(-1)!
      const frontLeft = new THREE.Vector3(-Math.SQRT1_2, 0, Math.SQRT1_2)
      const alongWall = new THREE.Vector3(Math.SQRT1_2, 0, Math.SQRT1_2)
      const rest = new THREE.Vector3(-50, 10, -50).addScaledVector(frontLeft, 105).addScaledVector(alongWall, 30)
      rest.y = 8.7
      expect(end.distanceTo(rest)).toBeLessThan(1e-9)
      expect(rig.connector.visible).toBe(true)
      const behind = end.clone().addScaledVector(dir, -3.5)
      expect(rig.connector.position.distanceTo(behind)).toBeLessThan(1e-9)
    })

    it('the detach clip pulls out first, then swings to rest; the attach clip brings it back into the boot', () => {
      rig.parts.apply(frameFor({ tube: { attached: false, clip: 'detach', t: 0 } }), false)
      expect(rig.solveCalls.at(-1)![0].toArray()).toEqual(bootEnd.toArray())
      expect(rig.connector.visible).toBe(false)

      rig.parts.apply(frameFor({ tube: { attached: false, clip: 'detach', t: 0.15 } }), false)
      expect(rig.solveCalls.at(-1)![0].toArray()).toEqual([29, 50, 0])
      expect(rig.connector.visible).toBe(true)

      rig.parts.apply(frameFor({ tube: { attached: false, clip: 'detach', t: 1 } }), false)
      expect(rig.solveCalls.at(-1)![0].y).toBeCloseTo(8.7, 6)
      expect(rig.connector.visible).toBe(true)

      rig.parts.apply(frameFor({ tube: { attached: true, clip: 'attach', t: 1 } }), false)
      expect(rig.solveCalls.at(-1)![0].toArray()).toEqual(bootEnd.toArray())
      expect(rig.connector.visible).toBe(false)
    })

    it('re-solving is skipped while the tube pose is unchanged', () => {
      rig.parts.apply(frameFor(), false)
      const calls = rig.solveCalls.length
      rig.parts.apply(frameFor(), false)
      expect(rig.solveCalls.length).toBe(calls)
      rig.parts.apply(frameFor({ tube: { unlocking: true } }), false)
      expect(rig.solveCalls.length).toBe(calls + 1)
    })
  })

  describe('the spool, strand and ring', () => {
    it('spool visibility follows the frame', () => {
      rig.parts.apply(frameFor({ spool: false }), false)
      expect(rig.spool.visible).toBe(false)
      rig.parts.apply(frameFor({ spool: true }), false)
      expect(rig.spool.visible).toBe(true)
    })

    it('loaded, the strand is drawn whole, the tail is not, and the reel has turned', () => {
      rig.parts.apply(frameFor({ filament: { loaded: true } }), false)
      expect(rig.strand.visible).toBe(true)
      expect(rig.strand.geometry.drawRange.count).toBe(160 * 8 * 6)
      expect(rig.tail.visible).toBe(false)
      expect(rig.tail.geometry.drawRange.count).toBe(0)
      expect(rig.ring.visible).toBe(false)
      expect(rig.reel.rotation.z).toBeLessThan(-1)
    })

    it('unloaded, the tail is drawn whole in its hole and the reel is back', () => {
      rig.parts.apply(frameFor({ filament: { loaded: false } }), false)
      expect(rig.strand.visible).toBe(false)
      expect(rig.strand.geometry.drawRange.count).toBe(0)
      expect(rig.tail.visible).toBe(true)
      expect(rig.tail.geometry.drawRange.count).toBe(24 * 8 * 6)
      expect(rig.reel.rotation.z).toBeCloseTo(0, 6)
    })

    it('the load clip grows the strand, then sends the ring down the hose', () => {
      rig.parts.apply(frameFor({ filament: { loaded: true } }), false)
      const loadedTurn = rig.reel.rotation.z

      rig.parts.apply(frameFor({ filament: { loaded: true, clip: 'load', t: 0 } }), false)
      expect(rig.tail.visible).toBe(true)
      expect(rig.strand.visible).toBe(false)

      rig.parts.apply(frameFor({ filament: { loaded: true, clip: 'load', t: 0.36 } }), false)
      expect(rig.strand.visible).toBe(true)
      expect(rig.strand.geometry.drawRange.count).toBe(80 * 8 * 6)
      expect(rig.tail.visible).toBe(false)
      expect(rig.reel.rotation.z).toBeCloseTo(loadedTurn / 2, 6)

      rig.parts.apply(frameFor({ filament: { loaded: true, clip: 'load', t: 0.8 } }), false)
      expect(rig.ring.visible).toBe(true)
      expect(rig.ring.material.opacity).toBeCloseTo(0.9, 6)
      // Halfway along the hose: between hose frames 1 and 2 of the fixture.
      expect(rig.ring.position.x).toBeCloseTo(150, 4)
    })

    it('the unload clip brings the ring back up the hose, winds the strand back and ends in the hole', () => {
      rig.parts.apply(frameFor({ filament: { loaded: false, clip: 'unload', t: 0.18 } }), false)
      expect(rig.ring.visible).toBe(true)
      expect(rig.ring.position.x).toBeCloseTo(150, 4)
      expect(rig.strand.visible).toBe(true)

      rig.parts.apply(frameFor({ filament: { loaded: false, clip: 'unload', t: 1 } }), false)
      expect(rig.strand.visible).toBe(false)
      expect(rig.tail.visible).toBe(true)
      expect(rig.ring.visible).toBe(false)
    })

    it('auto-load pulses the ring at the boot while loading, sinks it on grab, flashes it on failure, and lets go after 900 ms', () => {
      const loaded = (autoLoad: string, autoLoadAge: number) => frameFor({ filament: { loaded: true, autoLoad: autoLoad as any, autoLoadAge } })

      rig.parts.apply(loaded('loading', 0), false)
      expect(rig.ring.visible).toBe(true)
      expect(rig.ring.position.x).toBeCloseTo(33, 4)
      expect(rig.ring.scale.x).toBeCloseTo(1, 6)
      expect(rig.ring.material.opacity).toBeCloseTo(0.9, 6)

      rig.parts.apply(loaded('grabbed', 450), false)
      expect(rig.ring.visible).toBe(true)
      expect(rig.ring.scale.x).toBeCloseTo(0.825, 6)
      expect(rig.ring.material.opacity).toBeCloseTo(0.45, 6)

      rig.parts.apply(loaded('failed', 450), false)
      expect(rig.ring.visible).toBe(true)
      expect(rig.ring.material.opacity).toBeCloseTo(0.675, 6)
      expect((rig.ring.material as THREE.MeshBasicMaterial).color.getHexString()).toBe('f06b61')

      rig.parts.apply(loaded('grabbed', 900), false)
      expect(rig.ring.visible).toBe(false)
    })

    it('auto-load ring states only show while loaded', () => {
      rig.parts.apply(frameFor({ filament: { loaded: false, autoLoad: 'loading', autoLoadAge: 0 } }), false)
      expect(rig.ring.visible).toBe(false)
    })

    it('setColour recolours the wound filament, the strand and the ring', () => {
      rig.parts.setColour(0x00ff00)
      expect((rig.mats.filament as THREE.MeshPhysicalMaterial).color.getHexString()).toBe('00ff00')
      expect(((rig.strand.material as THREE.Material) as THREE.MeshPhysicalMaterial).color.getHexString()).toBe('00ff00')
      expect((rig.ring.material as THREE.MeshBasicMaterial).color.getHexString()).toBe('00ff00')
      expect(rig.tail.material).toBe(rig.strand.material)
    })
  })

  describe('the column', () => {
    const rest = new THREE.Vector3(0, 50, -80)

    it('seated, the mast is at rest', () => {
      rig.parts.apply(frameFor(), false)
      expect(rig.mast.position.toArray()).toEqual(rest.toArray())
      expect(rig.parts.plateOff()).toBe(0)
    })

    it('the first part of the way out is straight up, and plateOff follows the column', () => {
      rig.parts.apply(frameFor({ column: { level: 0.05 } }), false)
      expect(rig.mast.position.x).toBe(rest.x)
      expect(rig.mast.position.z).toBe(rest.z)
      expect(rig.mast.position.y).toBeCloseTo(60.5, 4)
      expect(rig.parts.plateOff()).toBeCloseTo(0.05, 6)
    })

    it('halfway out it has swung sideways and is still lifted', () => {
      rig.parts.apply(frameFor({ column: { level: 0.5 } }), false)
      expect(rig.mast.position.x).toBeCloseTo(-17.5, 4)
      expect(rig.mast.position.y).toBeGreaterThan(rest.y + 60)
      expect(rig.mast.position.z).toBe(rest.z)
    })

    it('all the way out it sits beside the model at its own height', () => {
      rig.parts.apply(frameFor({ column: { level: 1 } }), false)
      expect(rig.mast.position.toArray()).toEqual([-140, 50, -80])
      expect(rig.parts.plateOff()).toBe(1)
    })
  })

  it('works with no mast: the column part is skipped and the plate still reports', () => {
    const bare = makeRig(false)
    expect(() => bare.parts.apply(frameFor({ column: { level: 1 } }), false)).not.toThrow()
    // No mast to be off: the column level contributes nothing.
    expect(bare.parts.plateOff()).toBe(0)
    bare.parts.apply(frameFor({ column: { level: 1 }, plate: { on: false } }), false)
    expect(bare.parts.plateOff()).toBe(1)
  })
})
