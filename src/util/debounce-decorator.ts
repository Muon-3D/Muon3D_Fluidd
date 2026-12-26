import { createDecorator } from 'vue-class-component'

/**
 * `@Debounce(750)` on a component's method: it runs once, that long after the last call, with the last call's arguments.
 * Ours since KAN-13770: the package this came from brought a second copy of Vue into the main file.
 */
export function Debounce (ms: number) {
  return createDecorator((options, name) => {
    const methods = options.methods as Record<string, (...args: unknown[]) => unknown> | undefined
    const original = methods?.[name]
    if (!methods || !original) throw new Error(`@Debounce: ${name} is not a method`)
    let timer = 0
    methods[name] = function (this: unknown, ...args: unknown[]) {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => original.apply(this, args), ms)
    }
  })
}
