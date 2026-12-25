import * as THREE from 'three'

/**
 * Every shader program the first frames of a model will ask for, as separate small jobs (KAN-13935). renderer.compile()
 * of the scene alone builds only the picture pass: the glass's own pass (drawn into a linear target, with no tone
 * mapping), the shadow pass and the backdrop would each be built by the first frame, holding the page. Each job only
 * asks for its build; nothing here waits for one.
 */
export interface WarmShaders {
  jobs: Array<() => void>;
  /** Lets the stand-ins go. Not before the model they warmed is done with: a program lives while a material holds it. */
  dispose: () => void;
}

/** The side the shadow pass draws of a surface, as three's shadow map picks it. */
const SHADOW_SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide }

const materialsOf = (mesh: THREE.Mesh) => ([] as THREE.Material[]).concat(mesh.material)

export function warmShaders (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): WarmShaders {
  const jobs: Array<() => void> = []
  const made: Array<{ dispose: () => void }> = []
  // Stands for every target that is not the screen: only that decides the programs, not its size or kind.
  const target = new THREE.WebGLRenderTarget(1, 1)
  made.push(target)

  const offScreen = (build: () => void) => {
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    try {
      build()
    } finally {
      renderer.setRenderTarget(before)
    }
  }

  const drawn: THREE.Mesh[] = []
  scene.traverse(o => {
    if ((o as THREE.Mesh).material) drawn.push(o as THREE.Mesh)
  })
  const transmissive = (m: THREE.Material) => ((m as THREE.MeshPhysicalMaterial).transmission ?? 0) > 0
  const seesThrough = drawn.some(mesh => materialsOf(mesh).some(transmissive))

  // The picture, then the glass's pass: the same meshes into a target, the glass's far side too.
  for (const mesh of drawn) jobs.push(() => { renderer.compile(mesh, camera, scene) })
  if (seesThrough) {
    for (const mesh of drawn) {
      jobs.push(() => offScreen(() => {
        const turned = materialsOf(mesh).filter(m => transmissive(m) && m.side === THREE.DoubleSide)
        for (const m of turned) Object.assign(m, { side: THREE.BackSide, needsUpdate: true })
        try {
          renderer.compile(mesh, camera, scene)
        } finally {
          for (const m of turned) Object.assign(m, { side: THREE.DoubleSide, needsUpdate: true })
        }
      }))
    }
  }

  // The shadow pass draws each mesh that casts with a depth material of three's own; one like it warms the same program.
  if (renderer.shadowMap.enabled && scene.getObjectsByProperty('castShadow', true).some(o => (o as THREE.Light).isLight)) {
    const depths = new Map<string, THREE.MeshDepthMaterial>()
    for (const mesh of drawn) {
      if (!mesh.castShadow) continue
      for (const m of materialsOf(mesh)) {
        const source = m as THREE.MeshStandardMaterial
        const side = m.shadowSide ?? SHADOW_SIDE[m.side]
        const cut = source.alphaTest > 0
        const key = `${side}${cut ? source.uuid : ''}`
        let depth = (mesh.customDepthMaterial as THREE.MeshDepthMaterial | undefined) ?? depths.get(key)
        if (!depth) {
          depth = new THREE.MeshDepthMaterial({ side, alphaTest: source.alphaTest, map: cut ? source.map : null, alphaMap: cut ? source.alphaMap : null })
          depths.set(key, depth)
          made.push(depth)
        }
        const standIn = depth
        jobs.push(() => offScreen(() => {
          const own = mesh.material
          const ownSide = standIn.side
          mesh.material = standIn
          standIn.side = side
          try {
            renderer.compile(mesh, camera, scene)
          } finally {
            mesh.material = own
            // A mesh's own depth material is left as it was found.
            standIn.side = ownSide
          }
        }))
      }
    }
  }

  // The backdrop, as three's WebGLBackground draws a flat texture.
  const background = scene.background
  if (background && (background as THREE.Texture).isTexture) {
    const material = new THREE.ShaderMaterial({
      name: 'BackgroundMaterial',
      uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.background.uniforms),
      vertexShader: THREE.ShaderLib.background.vertexShader,
      fragmentShader: THREE.ShaderLib.background.fragmentShader,
      side: THREE.FrontSide,
      depthTest: false,
      depthWrite: false,
      fog: false
    })
    Object.defineProperty(material, 'map', { get: () => material.uniforms.t2D.value })
    material.uniforms.t2D.value = background
    material.toneMapped = (background as THREE.Texture).colorSpace !== THREE.SRGBColorSpace
    const plane = new THREE.PlaneGeometry(2, 2)
    plane.deleteAttribute('normal')
    const mesh = new THREE.Mesh(plane, material)
    made.push(material, plane)
    jobs.push(() => { renderer.compile(mesh, camera, scene) })
    if (seesThrough) jobs.push(() => offScreen(() => { renderer.compile(mesh, camera, scene) }))
  }

  return { jobs, dispose: () => { for (const thing of made) thing.dispose() } }
}

/** What of three's PMREMGenerator the warm-up reaches into; private there, so each is asked for only if it is there. */
interface PmremInsides {
  _setSize?: (cubeSize: number) => void;
  _allocateTargets?: () => THREE.WebGLRenderTarget;
  _equirectMaterial?: THREE.Material | null;
  _ggxMaterial?: THREE.Material | null;
  _blurMaterial?: THREE.Material | null;
}

/**
 * Asks for the programs that turn an equirectangular studio `width` pixels wide into reflections. They draw into a
 * target, and from geometry that has positions, so they are asked for that way: asked for without either (as three's
 * own compileEquirectangularShader does), three builds others, and the first draw builds these.
 */
export function warmStudio (renderer: THREE.WebGLRenderer, pmrem: THREE.PMREMGenerator, width: number) {
  const target = new THREE.WebGLRenderTarget(1, 1)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3))
  const camera = new THREE.OrthographicCamera()
  const before = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  try {
    // Makes the material; its own build of it is not the one drawn.
    pmrem.compileEquirectangularShader()
    const inside = pmrem as unknown as PmremInsides
    inside._setSize?.(width / 4)
    inside._allocateTargets?.().dispose()
    for (const material of [inside._equirectMaterial, inside._ggxMaterial, inside._blurMaterial]) {
      if (material) renderer.compile(new THREE.Mesh(geometry, material), camera)
    }
  } finally {
    renderer.setRenderTarget(before)
    target.dispose()
    geometry.dispose()
  }
}
