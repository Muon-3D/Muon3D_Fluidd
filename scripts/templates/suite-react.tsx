import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from 'react'
import { mountHeader, type HeaderOptions } from './header'

type Props = ComponentPropsWithoutRef<'header'> & { options: HeaderOptions, routeKey?: string }

// A loading shell can be replaced in the same commit. Keep only a row index,
// never the previous session, privileges or account menu.
let replacing: { product: string, routeKey?: string, index: number } | undefined

// The two slots are owned by the shared renderer. React owns the tools between them.
export function SuiteHeader ({ options, routeKey, children, ...props }: Props) {
  const start = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const instance = useRef<ReturnType<typeof mountHeader> | null>(null)
  useLayoutEffect(() => {
    if (instance.current) instance.current.replace(options)
    else instance.current = mountHeader(start.current, end.current, options)
  })
  const product = options.product
  useLayoutEffect(() => {
    instance.current?.close()
    if (replacing?.product === product && replacing.routeKey === routeKey) {
      instance.current?.openProducts(replacing.index)
      replacing = undefined
    }
    return () => {
      const index = instance.current?.productIndex()
      if (index === undefined) return
      const saved = { product, routeKey, index }
      replacing = saved
      queueMicrotask(() => { if (replacing === saved) replacing = undefined })
    }
  }, [product, routeKey])
  useLayoutEffect(() => () => {
    instance.current?.destroy()
    instance.current = null
  }, [])
  return (
    <header {...props} data-muon-bar={options.product}>
      <div ref={start} />
      {children}
      <div ref={end} />
    </header>
  )
}
