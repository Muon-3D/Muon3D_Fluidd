import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { warmShaders, warmStudio } from '../warm-shaders'

/** A renderer that only notes what it is asked to build, and how. */
function fakeRenderer () {
  let target: THREE.WebGLRenderTarget | null = null
  const asked: Array<{ name: string, type: string, side: number, offScreen: boolean, position: boolean }> = []
  const renderer = {
    shadowMap: { enabled: true },
    getRenderTarget: () => target,
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => { target = next },
    compile: (object: THREE.Mesh) => {
      const material = object.material as THREE.Material
      asked.push({ name: material.name, type: material.type, side: material.side, offScreen: target !== null, position: !!object.geometry.getAttribute('position') })
    }
  }
  return { renderer: renderer as unknown as THREE.WebGLRenderer, asked, target: () => target }
}

describe('the shaders asked for ahead (KAN-13935)', () => {
  const scene = () => {
    const scene = new THREE.Scene()
    const light = new THREE.DirectionalLight()
    light.castShadow = true
    scene.add(light)
    const solid = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ name: 'solid' }))
    solid.castShadow = true
    const glass = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshPhysicalMaterial({ name: 'glass', transmission: 1, side: THREE.DoubleSide }))
    scene.add(solid, glass)
    scene.background = new THREE.Texture()
    scene.background.colorSpace = THREE.SRGBColorSpace
    return { scene, solid, glass }
  }

  it('asks for the picture, the glass\'s pass, the shadow pass and the backdrop, and puts everything back', () => {
    const { scene: s, solid, glass } = scene()
    const own = solid.material
    const r = fakeRenderer()
    const warm = warmShaders(r.renderer, s, new THREE.PerspectiveCamera())
    for (const job of warm.jobs) job()
    const of = (name: string) => r.asked.filter(a => a.name === name).map(a => [a.offScreen, a.side])
    expect(of('solid')).toEqual([[false, THREE.FrontSide], [true, THREE.FrontSide]])
    expect(of('glass')).toEqual([[false, THREE.DoubleSide], [true, THREE.BackSide]])
    expect(of('BackgroundMaterial').map(a => a[0])).toEqual([false, true])
    // three draws shadows with a plain MeshDepthMaterial, the far side of a front-sided surface.
    expect(r.asked.filter(a => a.type === 'MeshDepthMaterial').map(a => [a.offScreen, a.side])).toEqual([[true, THREE.BackSide]])
    expect(solid.material).toBe(own)
    expect((glass.material as THREE.Material).side).toBe(THREE.DoubleSide)
    expect(r.target()).toBeNull()
  })

  it('leaves a mesh\'s own depth material as it was', () => {
    const { scene: s, solid } = scene()
    const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide })
    solid.customDepthMaterial = depth
    const r = fakeRenderer()
    for (const job of warmShaders(r.renderer, s, new THREE.PerspectiveCamera()).jobs) job()
    expect(depth.side).toBe(THREE.DoubleSide)
  })

  // warm-shaders.ts copies what three does inside (the shadow pass, the backdrop, the studio's three programs). A new
  // version may build others, and the first frame would hold the page again without any error: look through it, measure
  // the start again, then raise this.
  it('is written for this version of three', () => {
    expect(THREE.REVISION).toBe('185')
  })

  it('asks for the studio\'s three programs, into a target and from positions', () => {
    const compile = vi.fn()
    const r = fakeRenderer()
    const renderer = Object.assign(r.renderer, { compile })
    const pmrem = new THREE.PMREMGenerator(renderer)
    const seen: Array<[string, boolean, boolean]> = []
    compile.mockImplementation((mesh: THREE.Mesh) => {
      seen.push([(mesh.material as THREE.Material).name, r.target() !== null, !!mesh.geometry.getAttribute('position')])
    })
    warmStudio(renderer, pmrem, 1024)
    // The first is three's own ahead-of-time build, which the draw does not use.
    expect(seen.slice(1)).toEqual([
      ['EquirectangularToCubeUV', true, true],
      ['PMREMGGXConvolution', true, true],
      ['SphericalGaussianBlur', true, true]
    ])
    expect(r.target()).toBeNull()
  })
})
