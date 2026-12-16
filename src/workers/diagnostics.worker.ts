// A separately served worker has its own script policy. A blank iframe or
// blob worker would inherit Control's ban on dynamic JavaScript.
// Keep the public "printer" binding stable through minification. Only the
// collector is code, the printer snapshot is passed as data.
// eslint-disable-next-line no-new-func
const evaluate = new Function('printer', 'collector', 'return eval(collector)')

self.onmessage = ({ data }) => {
  const printer = JSON.parse(data.snapshot)
  const results = Object.create(null)
  for (const collector of data.collectors) {
    try {
      results[collector] = evaluate(printer, collector)
    } catch (error) {
      results[collector] = error instanceof Error ? error.message : 'Unknown Error'
    }
  }
  self.postMessage(JSON.stringify(results))
}
