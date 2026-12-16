import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPrinterHistory, HISTORY_MAX, historyAuditKey, historyLine, loadHistory, needsHistoryAudit, printerHistory, recordOutcome, updateHistory } from '../history'

describe('update history', () => {
  beforeEach(() => {
    localStorage.clear()
    updateHistory.printer = ''
    updateHistory.entries = []
  })

  it('keeps what this browser followed, newest first, once each, per printer', () => {
    recordOutcome('boxwood', { version: 'a', outcome: 'updated', at: 1000 })
    recordOutcome('boxwood', { version: 'a', outcome: 'updated', at: 2000 })
    recordOutcome('boxwood', { version: 'b', outcome: 'rolled_back', at: 5 * 60 * 60 * 1000 })
    updateHistory.printer = ''
    expect(loadHistory('boxwood').map(e => e.version)).toEqual(['b', 'a'])
    expect(loadHistory('hazel')).toEqual([])
  })

  it('keeps at most ten', () => {
    for (let i = 0; i < 15; i++) recordOutcome('boxwood', { version: `v${i}`, outcome: 'updated', at: i * 2 * 60 * 60 * 1000 })
    expect(loadHistory('boxwood')).toHaveLength(HISTORY_MAX)
  })

  it('reads the printer\'s own list when it reports one, newest first', () => {
    const list = printerHistory({
      history: [
        { version: 'a', outcome: 'updated', finished_at: '2026-10-28T10:00:00Z' },
        { version: 'b', outcome: 'rolled_back', finished_at: '2026-10-30T10:00:00Z' },
        { version: 'c', outcome: 'weird', finished_at: '2026-10-31T10:00:00Z' }
      ]
    } as never)
    expect(list?.map(e => e.version)).toEqual(['b', 'a'])
    expect(printerHistory({} as never)).toBeNull()
  })

  it('says how each one ended in plain words', () => {
    expect(historyLine({ version: 'a', outcome: 'updated', at: 0 }, 'Boxwood')).toBe('Installed')
    expect(historyLine({ version: 'a', outcome: 'rolled_back', at: 0 }, 'Boxwood')).toBe("Didn't finish, so Boxwood went back to the version it had")
    expect(historyLine({ version: 'a', outcome: 'failed', at: 0 }, 'Boxwood')).toBe("Didn't install; nothing changed")
  })
})

describe('printer history (KAN-9228)', () => {
  const rows = [
    { version: '1', outcome: 'updated', finished_at: '2026-12-01T10:00:00Z' },
    { version: '2', channel: 'dev', outcome: 'failed', finished_at: '2026-12-05T10:00:00Z' },
    { version: '3', outcome: 'nonsense', finished_at: '2026-12-06T10:00:00Z' }
  ]
  it('status.history: present is read newest first, null and absent are "not on status"', () => {
    expect(printerHistory({ state: 'idle', history: rows } as never)?.map(e => e.version)).toEqual(['2', '1'])
    expect(printerHistory({ state: 'idle', history: rows } as never)?.map(e => e.channel)).toEqual(['dev', null])
    expect(printerHistory({ state: 'idle', history: null } as never)).toBeNull()
    expect(printerHistory({ state: 'idle' } as never)).toBeNull()
    expect(printerHistory({ history: [{ ...rows[0], finished_at: null }] } as never)).toBeNull()
    expect(printerHistory({ state: 'idle', history: [] } as never)).toEqual([])
  })
  it('audits changed undated attempts, independent of order and unrelated status rows', () => {
    const key = (...history: unknown[]) => historyAuditKey('boxwood', { history } as never)
    const rollback = { version: '2', outcome: 'rolled_back', finished_at: null }
    const failed = { ...rollback, outcome: 'failed' }
    expect(historyAuditKey('boxwood', null)).not.toBeNull()
    expect(key(rows[0])).toBeNull()
    expect(key(rollback, failed)).toBe(key(failed, rows[0], rollback))
    expect(key(rollback)).not.toBe(key(failed))
    expect(key(rollback)).not.toBe(key(rollback, rollback))
    expect(key(rollback)).not.toBe(historyAuditKey('hazel', { history: [rollback] } as never))
  })
  it('fills only missing outcomes and keeps dated rows if the audit log fails', () => {
    const status = { history: [rows[0], { ...rows[0], finished_at: null }] } as never
    const dated = Date.parse(rows[0].finished_at)
    expect(needsHistoryAudit(status)).toBe(true)
    expect(needsHistoryAudit({ history: rows } as never)).toBe(false)
    expect(printerHistory(status, null)?.map(row => row.at)).toEqual([dated])
    const entry = { version: '1', outcome: 'updated' as const, at: dated }
    const audit = [entry, { ...entry, at: dated - 1 }, { ...entry, at: dated - 2 }]
    expect(printerHistory(status, audit)?.map(row => row.at)).toEqual([dated, dated - 1])
  })
  it('falls back to /update/history, bare, as { history } or inside { result }', async () => {
    const get = (data: unknown, status = 200) => vi.fn(async () => ({ status, data }))
    expect((await fetchPrinterHistory(get(rows)))?.length).toBe(2)
    expect((await fetchPrinterHistory(get({ history: rows })))?.length).toBe(2)
    expect((await fetchPrinterHistory(get({ result: { history: rows } })))?.length).toBe(2)
    expect((await fetchPrinterHistory(get({ result: rows })))?.length).toBe(2)
  })
  it('reads the real /update/history shape wrapped by Moonraker', async () => {
    const entries = [
      { id: 1, at: '2026-12-01T09:00:00Z', from_version: '0', to_version: '1', initiated_by: 'owner', state: 'installed', channel: 'test', finished_at: '2026-12-01T09:30:00Z' },
      { id: 2, at: '2026-12-03T09:00:00Z', from_version: '1', to_version: '2', initiated_by: 'muon', state: 'rolled_back', finished_at: null },
      { id: 3, at: '2026-12-04T09:00:00Z', from_version: '1', to_version: '3', initiated_by: 'owner', state: 'not_activated', finished_at: '2026-12-04T10:00:00Z' },
      { id: 4, at: '2026-12-05T09:00:00Z', from_version: '1', to_version: '4', initiated_by: 'owner', state: 'pending', finished_at: null }
    ]
    const got = await fetchPrinterHistory(vi.fn(async () => ({ status: 200, data: { result: { entries } } })))
    expect(got?.map(e => [e.version, e.outcome])).toEqual([['3', 'failed'], ['2', 'rolled_back'], ['1', 'updated']])
    expect(got?.[2].channel).toBe('test')
    expect(got?.[1].at).toBe(Date.parse('2026-12-03T09:00:00Z'))
  })
  it('a failing or useless /update/history is null, never an error', async () => {
    expect(await fetchPrinterHistory(vi.fn(async () => ({ status: 404 })))).toBeNull()
    expect(await fetchPrinterHistory(vi.fn(async () => ({ status: 200, data: 'x' })))).toBeNull()
    expect(await fetchPrinterHistory(vi.fn(async () => { throw new Error('offline') }))).toBeNull()
  })
})
