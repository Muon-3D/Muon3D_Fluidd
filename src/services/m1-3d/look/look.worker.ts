import { serve, type Ask } from './serve'

const take = serve(a => postMessage(a))
self.onmessage = (e: MessageEvent<Ask>) => take(e.data)
