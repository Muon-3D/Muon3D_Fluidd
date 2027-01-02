import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { PartLight } from '../part-light'

const mesh = () => new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial())
const materialOf = (light: PartLight) => (light as any).material as THREE.MeshBasicMaterial

describe('PartLight', () => {
  let light: PartLight

  beforeEach(() => { light = new PartLight() })

  it('starts on the accent colour', () => {
    expect(light.accent.getHexString()).toBe('80d6d1')
  })

  it('the overlay material is drawn over its part in the opaque pass with custom blending', () => {
    const material = materialOf(light)
    expect(material.transparent).toBe(false)
    expect(material.depthWrite).toBe(false)
    expect(material.blending).toBe(THREE.CustomBlending)
    expect(material.blendSrc).toBe(THREE.SrcAlphaFactor)
    expect(material.blendDst).toBe(THREE.OneMinusSrcAlphaFactor)
    expect(material.polygonOffset).toBe(true)
    expect(material.polygonOffsetFactor).toBe(-1)
    expect(material.polygonOffsetUnits).toBe(-1)
  })

  it('active lights a mesh with a tinted copy sharing its geometry, marked and unpickable', () => {
    const part = mesh()
    light.light([part], 'active')

    expect(part.children).toHaveLength(1)
    const copy = part.children[0] as THREE.Mesh
    expect(copy.geometry).toBe(part.geometry)
    expect(copy.material).toBe(materialOf(light))
    expect(materialOf(light).color.getHexString()).toBe('80d6d1')
    expect(materialOf(light).opacity).toBe(0.55)
    expect(copy.userData.partOverlay).toBe(true)
    expect(copy.renderOrder).toBe(10)
    expect(copy.raycast).not.toBe(THREE.Mesh.prototype.raycast)
  })

  it('info is a faint grey at lower opacity', () => {
    const part = mesh()
    light.light([part], 'info')
    expect(materialOf(light).color.getHexString()).toBe('aab4be')
    expect(materialOf(light).opacity).toBe(0.3)
  })

  it('a changed accent is what active uses', () => {
    light.accent = new THREE.Color('#ff0000')
    light.light([mesh()], 'active')
    expect(materialOf(light).color.getHexString()).toBe('ff0000')
  })

  it('lighting again replaces the old overlays instead of stacking them', () => {
    const first = mesh()
    const second = mesh()
    light.light([first], 'active')
    light.light([second, first], 'info')
    expect(first.children).toHaveLength(1)
    expect(second.children).toHaveLength(1)
    expect(materialOf(light).opacity).toBe(0.3)
  })

  it('lighting nothing clears what was lit', () => {
    const part = mesh()
    light.light([part], 'active')
    light.light([], 'active')
    expect(part.children).toHaveLength(0)
  })

  it('clear removes every overlay from its parent and is safe to repeat', () => {
    const a = mesh()
    const b = mesh()
    light.light([a, b], 'active')
    light.clear()
    expect(a.children).toHaveLength(0)
    expect(b.children).toHaveLength(0)
    expect(() => light.clear()).not.toThrow()
  })

  it('the original meshes keep their own material and are untouched', () => {
    const own = new THREE.MeshBasicMaterial({ color: 0x123456 })
    const part = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), own)
    light.light([part], 'active')
    expect(part.material).toBe(own)
    expect(own.color.getHexString()).toBe('123456')
  })

  it('a skinned copy sits beside its mesh, with the mesh transform and skeleton', () => {
    const parent = new THREE.Group()
    const bone = new THREE.Bone()
    const skeleton = new THREE.Skeleton([bone])
    const skinned = new THREE.SkinnedMesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial())
    skinned.bind(skeleton)
    skinned.position.set(3, 4, 5)
    skinned.rotation.y = 0.5
    skinned.scale.setScalar(2)
    parent.add(skinned)

    light.light([skinned], 'active')

    expect(skinned.children).toHaveLength(0)
    const copy = parent.children.find(child => child !== skinned) as THREE.SkinnedMesh
    expect(copy).toBeTruthy()
    expect(copy.isSkinnedMesh).toBe(true)
    expect(copy.geometry).toBe(skinned.geometry)
    expect(copy.skeleton).toBe(skeleton)
    expect(copy.position.toArray()).toEqual([3, 4, 5])
    expect(copy.scale.toArray()).toEqual([2, 2, 2])
    expect(copy.quaternion.angleTo(skinned.quaternion)).toBeLessThan(1e-6)
    expect(copy.userData.partOverlay).toBe(true)

    light.clear()
    expect(parent.children).toEqual([skinned])
  })

  it('dispose clears the overlays and disposes the shared material', () => {
    const part = mesh()
    light.light([part], 'active')
    const dispose = vi.spyOn(materialOf(light), 'dispose')
    light.dispose()
    expect(part.children).toHaveLength(0)
    expect(dispose).toHaveBeenCalledTimes(1)
    dispose.mockRestore()
  })

  it('the overlay raycast is a no-op even though the geometry could be hit', () => {
    const part = mesh()
    light.light([part], 'active')
    const copy = part.children[0] as THREE.Mesh
    const hits: THREE.Intersection[] = []
    expect(() => copy.raycast(new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1)), hits)).not.toThrow()
    expect(hits).toEqual([])
  })
})
