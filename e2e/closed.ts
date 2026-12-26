/**
 * Browser tests reach this computer and nothing else (KAN-14154). A printer may stand on the network of the machine that
 * runs them, and Control asks around by itself. So every config hands the browser a proxy where nobody listens: a request
 * or a WebSocket to any other address is refused at once. What a test answers itself (page.route, page.routeWebSocket)
 * never gets that far. closed.spec.ts holds both; tests/unit/__tests__/browser-tests-closed.spec.ts holds that no config
 * is without it.
 */
const HERE = ['localhost', '127.0.0.1', '[::1]']

/** `own`: names that the browser of this very test resolves to this computer (`--host-resolver-rules`). */
export const closed = (...own: string[]) => ({ server: 'http://127.0.0.1:9', bypass: [...HERE, ...own].join(',') })
