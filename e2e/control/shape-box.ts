import type { Locator } from '@playwright/test'

/**
 * The box of an SVG shape's own geometry. Locator.boundingBox() on a stroked path is
 * inflated by the stroke (about 2 px a side measured on the notch outline, KAN-9225),
 * which is not the shape; getBoundingClientRect() on the path is the geometry alone,
 * so the notch can be held to the slicer outline within 1 mm.
 */
export async function shapeBox (shape: Locator): Promise<{ x: number, y: number, width: number, height: number } | null> {
  return shape.evaluate(el => {
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, width: r.width, height: r.height }
  })
}
