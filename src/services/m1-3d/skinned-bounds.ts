import * as THREE from 'three'

/** Vertices moved between two looks at the clock. */
const PER_LOOK = 256

/**
 * Works out the bounds of a model's skinned meshes (the hose, the belt) a piece at a time (KAN-13935). Left to three,
 * each is worked out in one go by whoever asks first (a box of the whole model, the first frame), moving every vertex
 * by its bones. The sums are SkinnedMesh.computeBoundingBox and computeBoundingSphere's own, at the pose the model is
 * in now. False once `pause` says the model is no longer wanted.
 */
export async function skinnedBounds (root: THREE.Object3D, pause: () => Promise<boolean>): Promise<boolean> {
  root.updateMatrixWorld(true)
  const meshes: THREE.SkinnedMesh[] = []
  root.traverse(o => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh)
  })
  const vertex = new THREE.Vector3()
  for (const mesh of meshes) {
    const box = new THREE.Box3()
    const sphere = new THREE.Sphere().makeEmpty()
    const count = mesh.geometry.getAttribute('position').count
    for (let i = 0; i < count; i++) {
      if (i % PER_LOOK === 0 && !await pause()) return false
      mesh.getVertexPosition(i, vertex)
      box.expandByPoint(vertex)
      sphere.expandByPoint(vertex)
    }
    mesh.boundingBox = box
    mesh.boundingSphere = sphere
  }
  return true
}
