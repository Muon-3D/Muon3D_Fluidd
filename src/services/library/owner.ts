import { sessionStamp } from '@/services/muon-cloud/api'
import { confirmedAccountId, onAccountCleared } from '@/services/muon-cloud/account-events'
import {
  createLibraryClient, createLibrarySession, createLibraryTransport, LibraryError as SharedLibraryError
} from '@/services/slicer-bridge/vendor/printer-client/library'
import { MODELS_AUDIENCE, MODELS_SERVICE_URL, MODELS_URL } from './transport'
import { modelsAssertion } from './assertion'
import { LibraryError } from './api'

const session = createLibrarySession({
  account: () => confirmedAccountId(sessionStamp()),
  issue: async (rejected) => {
    if (rejected) modelsAssertion.drop()
    const answer = await modelsAssertion.getWithExpiry()
    return { assertion: answer.assertion, expires_at: answer.expiresAt / 1000 }
  }
})

onAccountCleared(() => session.clear())

const options = {
  baseUrl: () => MODELS_URL,
  serviceAliases: [MODELS_SERVICE_URL, MODELS_AUDIENCE],
  session
}

export const ownerClient = createLibraryClient(options)
export const ownerTransport = createLibraryTransport(options)

export async function ownerCall<T> (work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof SharedLibraryError) {
      const code = error.code === 'signed_out' ? 'not-signed-in' : error.code
      throw new LibraryError(code, error.message, error.status)
    }
    throw error
  }
}
