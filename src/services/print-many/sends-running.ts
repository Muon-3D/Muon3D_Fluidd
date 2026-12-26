/** How many sends to printers this page is making now. services/print-many/send.ts alone counts; it imports nothing. */
let running = 0

export const printSendsRunning = (): boolean => running > 0

export async function countedSend<T> (send: () => Promise<T>): Promise<T> {
  running++
  try {
    return await send()
  } finally {
    running--
  }
}
