import type { Store } from 'vuex'
import type { RootState } from '../types'
import type { PreviewSource } from './types'
import { SocketActions } from '@/api/socketActions'
import { cloudState } from '@/services/muon-cloud/state'
import { currentPrinterGeneration } from '@/services/printer-pages/generation'

const account = () => cloudState.account?.id ?? null

/** A saved entry, address or connection number can remain the same when the printer changes. */
export function watchPreviewPrinter (store: Store<RootState>) {
  const { gcodePreview: preview, socket } = store.state
  const clear = () => store.dispatch('gcodePreview/reset')
  const set = (source: PreviewSource) => store.commit('gcodePreview/setSource', source)

  async function check (previous?: PreviewSource) {
    const pending: PreviewSource = {
      endpoint: previous?.endpoint ?? '',
      account: previous ? previous.account : account(),
      generation: previous?.generation ?? currentPrinterGeneration(),
      status: 'checking'
    }
    set(pending)
    // Ask only for an open preview, after the connection has finished identifying.
    // Each question owns a new object, even if a server reuses a connection id.
    await Promise.resolve()
    if (preview.source !== pending || !socket.open) return
    const answer = await SocketActions.serverMuonIdentity().catch(() => undefined) as { endpoint_id?: unknown } | undefined
    if (preview.source !== pending || !socket.open) return
    const id = typeof answer?.endpoint_id === 'string' ? answer.endpoint_id.trim().toLowerCase() : ''
    if (pending.account !== account() || pending.generation !== currentPrinterGeneration() ||
        (id && pending.endpoint && id !== pending.endpoint)) {
      await clear()
      return
    }
    // A reconnect cannot retroactively identify an anonymous file.
    if (!id || (previous && !pending.endpoint)) set({ ...pending, status: 'unknown' })
    else set({ ...pending, endpoint: id, status: 'confirmed' })
  }

  store.subscribe(({ type }) => {
    if (type !== 'gcodePreview/setFile' && type !== 'socket/setConnectionId' &&
        type !== 'socket/setReset' && type !== 'socket/setSocketOpen') return
    if (!preview.file) return
    if (type === 'gcodePreview/setFile') {
      check()
    } else if (type === 'socket/setConnectionId' && socket.open && preview.source) {
      check(preview.source)
    } else if ((type === 'socket/setReset' || type === 'socket/setSocketOpen') && preview.source) {
      set({ ...preview.source, status: 'checking' })
      if (store.state.spoolman.dialog.preview) store.commit('spoolman/setDialogState', { show: false })
    }
  })
  store.watch(account, () => { if (preview.file && preview.source?.account !== account()) clear() })
}
