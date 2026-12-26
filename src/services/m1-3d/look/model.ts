/** Longer than this and the model isn't waited for (ms): the still picture stays. */
export const MODEL_MS = 30_000

/** The light M1 (tools/m1-model/README.md), fetched once and unpacked by the browser as it comes. */
async function fetchModel (): Promise<ArrayBuffer> {
  const { default: url } = await import('@/assets/m1/m1-look.bin?url')
  const giveUp = new AbortController()
  const timer = setTimeout(() => giveUp.abort(new Error(`the model did not come within ${MODEL_MS / 1000} s`)), MODEL_MS)
  try {
    const answer = await fetch(url, { signal: giveUp.signal })
    if (!answer.ok || !answer.body) throw new Error(`the model answered ${answer.status}`)
    return await new Response(answer.body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()
  } finally {
    clearTimeout(timer)
  }
}

let model: Promise<ArrayBuffer> | null = null
/** The model, fetched once. One that did not come is not kept: the next view asks again. */
export function loadModel (): Promise<ArrayBuffer> {
  if (!model) {
    const asked = model = fetchModel()
    asked.catch(() => { if (model === asked) model = null })
  }
  return model
}
