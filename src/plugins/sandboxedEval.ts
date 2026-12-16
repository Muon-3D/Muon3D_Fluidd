import DiagnosticsWorker from '@/workers/diagnostics.worker.ts?worker'

/** Use the same JSON snapshot and collector semantics for charts and previews. */
export default async function collectMetrics (printer: object, collectors: string[]) {
  const worker = new DiagnosticsWorker()
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    const json = await new Promise<string>((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('Metrics collector timed out')), 5000)
      worker.onmessage = ({ data }) => resolve(data)
      worker.onerror = event => reject(new Error(event.message || 'Metrics collector failed'))
      worker.postMessage({ snapshot: JSON.stringify(printer), collectors })
    })
    return JSON.parse(json)
  } finally {
    clearTimeout(timeout)
    worker.terminate()
  }
}
