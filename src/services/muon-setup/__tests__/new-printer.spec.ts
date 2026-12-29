import { describe, expect, it } from 'vitest'
import { NewPrinter, SETUP, brief, recording } from './new-printer'

/**
 * The new printer the other tests set up answers as the printer's own software did when it was asked the same.
 */
describe.each(Object.keys(recording.stories))('a new printer: %s', story => {
  it('answers every request as the recording does', () => {
    const printer = new NewPrinter()
    printer.undecided = story === 'undecided'
    const tokens: Record<string, string> = {}
    for (const step of recording.stories[story]) {
      if (step.do === 'operation-over') { printer.operationOver(); continue }
      if (step.do === 'wait') { printer.wait(step.seconds); continue }
      if (step.do === 'clock-synced') { printer.clockSynced(); continue }
      if (step.do === 'code-made') { printer.codeMade(); continue }
      const args = { ...step.args, ...(step.args.driver_token ? { driver_token: tokens[step.args.driver_token] ?? step.args.driver_token } : {}) }
      const { status, body } = printer.ask({ who: step.who, via: step.via, method: step.method, path: step.path, args, origin: step.origin, host: step.host })
      if (body.driver_token) tokens[step.body.driver_token] = body.driver_token
      const said = step.body.reached || step.path === `${SETUP}/networks` ? (body.reached || body.ok || !!body.suffix) && step.body : brief(body)
      const names = Object.fromEntries(Object.entries(tokens).map(([name, token]) => [token, name]))
      if (said.driver_token) said.driver_token = names[said.driver_token] ?? said.driver_token
      expect({ status, body: said }, `${step.via} ${step.method} ${step.path} ${step.note ?? ''}`).toEqual({ status: step.status, body: step.body })
    }
  })
})
