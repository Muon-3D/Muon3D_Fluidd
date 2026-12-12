import { describe, expect, it } from 'vitest'
import { buildAccessories } from '../accessory-parts'
import { THREE, type M1Root } from '../load'

function makeRig (withMast: boolean) {
  const model = new THREE.Group() as M1Root
  const material = new THREE.MeshBasicMaterial()
  const bedLift = new THREE.Group()
  const bed = new THREE.Group()
  const glass = new THREE.Mesh(new THREE.BoxGeometry(200, 4, 180), material)
  bed.userData.glass = glass
  bed.add(glass)
  bedLift.add(bed)

  const conduit = new THREE.Mesh(
    new THREE.BoxGeometry(10, 10, 10),
    Object.assign(material, { hoseFrames: { image: { height: 4 } } })
  )
  const base = new THREE.Group()
  base.userData.socketAnchor = new THREE.Vector3()
  const pod = new THREE.Group()
  const spool = new THREE.Group()
  const display = new THREE.Group()
  model.add(bedLift, conduit, base, pod, spool, display)
  Object.assign(model.userData, { bedLift, bed, conduit, base, pod, spool, display })

  if (withMast) {
    const mast = new THREE.Mesh(new THREE.BoxGeometry(20, 200, 20), material)
    mast.position.set(0, 50, -80)
    model.add(mast)
    model.userData.mastYaw = mast
  }

  return buildAccessories(model, { dark: material }, () => {})
}

describe('plate-off bounds', () => {
  it('encloses the plate with finite bounds when the model has no mast', () => {
    const { plateOffBox } = makeRig(false)
    expect([...plateOffBox.min.toArray(), ...plateOffBox.max.toArray()].every(Number.isFinite)).toBe(true)
    expect(plateOffBox.isEmpty()).toBe(false)
    expect(plateOffBox.min.x).toBeGreaterThan(0)
  })

  it('includes the space to the left of the printer for a mast set aside', () => {
    const { plateOffBox } = makeRig(true)
    expect(plateOffBox.min.x).toBeLessThan(-100)
    expect(plateOffBox.max.x).toBeGreaterThan(0)
  })
})
