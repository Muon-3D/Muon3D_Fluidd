/** The light M1 the new look draws (src/assets/m1/README.md), fetched once and unpacked by the browser as it comes. */
export async function loadModel (): Promise<ArrayBuffer> {
  const { default: url } = await import('@/assets/m1/m1-look.bin?url')
  const answer = await fetch(url)
  if (!answer.ok || !answer.body) throw new Error(`the model answered ${answer.status}`)
  return new Response(answer.body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()
}
