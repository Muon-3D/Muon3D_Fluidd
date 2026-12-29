import { accountRequest } from '@/services/account/client'
import { storedToken } from '@/services/muon-cloud/api'
import { readAppearance, validAppearance, writeAppearance, type Appearance } from './appearance'
import { ACCENTS } from './general'

const path = '/v1/me/ui-preferences'
const defaults: Appearance = { color: ACCENTS[0].color, mode: 'dark' }

export class AccountAppearance {
  private session: { id: string, choices: Partial<Appearance>, edits: Partial<Appearance> } | null = null
  private pending = Promise.resolve()

  /** Unlike read(), do not treat an empty account's default as an explicit choice. */
  get accountMode () {
    return this.session?.edits.mode ?? this.session?.choices.mode
  }

  read () {
    return this.session ? { ...defaults, ...this.session.choices, ...this.session.edits } : readAppearance()
  }

  async switchTo (id: string | null, apply: () => void) {
    // applyPersonal restores the guest values after this synchronous reset.
    this.session = null
    if (!id) return
    const session = { id, choices: {}, edits: {} }
    this.session = session
    apply()
    const token = storedToken()
    if (!token) return
    try {
      const result = await accountRequest<Partial<Appearance>>('GET', path, undefined, { token })
      if (this.session !== session) return
      session.choices = validAppearance(result) ?? {}
      apply()
    } catch { /* The console may be offline. Keep this session's choices. */ }
  }

  save (patch: Partial<Appearance>) {
    const session = this.session
    if (!session) return writeAppearance({ ...readAppearance(), ...patch })
    Object.assign(session.edits, patch)
    const token = storedToken()
    if (!token) return
    this.pending = this.pending.then(async () => {
      if (this.session === session) await accountRequest('PATCH', path, patch, { token })
    }).catch(() => { /* Keep the local choice for this session. */ })
    return this.pending
  }
}

export const accountAppearance = new AccountAppearance()
