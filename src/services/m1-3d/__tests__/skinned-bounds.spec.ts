import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { skinnedBounds } from '../skinned-bounds'

/** A box skinned to two bones, the second moved, so the bones' part shows in the bounds. */
function skinned () {
  const geometry = new THREE.BoxGeometry(2, 2, 2, 8, 8, 8)
  const count = geometry.getAttribute('position').count
  const index = new Uint16Array(count * 4)
  const weight = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    index[i * 4] = i % 2
    weight[i * 4] = 1
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4))
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4))
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial())
  const bones = [new THREE.Bone(), new THREE.Bone()]
  const root = new THREE.Group()
  root.add(mesh, ...bones)
  root.updateMatrixWorld(true)
  mesh.bind(new THREE.Skeleton(bones))
  bones[1].position.set(5, 0, 0)
  return { root, mesh }
}

describe('the bounds of skinned meshes, a piece at a time (KAN-13935)', () => {
  it('are what three works out itself, with the page\'s turn on the way', async () => {
    const { root, mesh } = skinned()
    let turns = 0
    await expect(skinnedBounds(root, async () => { turns++; return true })).resolves.toBe(true)
    const box = mesh.boundingBox!.clone()
    const sphere = mesh.boundingSphere!.clone()
    mesh.computeBoundingBox()
    mesh.computeBoundingSphere()
    expect(box).toEqual(mesh.boundingBox)
    expect(sphere).toEqual(mesh.boundingSphere)
    expect(box.max.x).toBeGreaterThan(4)
    expect(turns).toBeGreaterThan(1)
  })

  it('stops where the model is no longer wanted', async () => {
    const { root, mesh } = skinned()
    await expect(skinnedBounds(root, async () => false)).resolves.toBe(false)
    expect(mesh.boundingBox).toBeFalsy()
  })
})
