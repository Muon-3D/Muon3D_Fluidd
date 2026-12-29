import { markRaw } from 'vue'
import { currentPrinterGeneration } from '@/services/printer-pages/generation'
import type { ActionTree } from 'vuex'
import type { GcodePreviewState, Layer, Move, Part, ParseGcodeWorkerClientMessage } from './types'
import type { RootState } from '../types'
import type { AppFile } from '@/store/files/types'
import { cancelDownload } from '@/services/gcode-preview/download'
import { startReader, stopReader, READ_ERROR } from '@/services/gcode-preview/reader'
import { unpackMoves } from '@/services/gcode-preview/move-batch'

// Freezing a whole array walks every index in JavaScriptCore. Keep the
// individually frozen records and reject writes without visiting them again.
// markRaw also keeps Vue's deep watchers out of the array.
function publish<T> (items: T[]): T[] {
  return new Proxy(markRaw(items), {
    set: () => false,
    deleteProperty: () => false,
    defineProperty: () => false,
    setPrototypeOf: () => false
  })
}

export const actions: ActionTree<GcodePreviewState, RootState> = {
  /**
   * Reset our store
   */
  async reset ({ commit, dispatch }) {
    dispatch('terminateParserWorker')
    commit('setReset')
    dispatch('applyViewerDefaults')
  },

  /** What a preview starts out showing, from Settings › G-code preview and 3D. */
  async applyViewerDefaults ({ commit, rootState }) {
    const config = rootState.config?.uiSettings.gcodePreview
    if (!config) return
    commit('setViewerState', { showMoves: config.showMoves !== false, showRetractions: config.showRetractions !== false })
  },

  terminateParserWorker ({ commit, state }, owner?: Worker) {
    if (!owner) cancelDownload(state)
    if (!state.parserWorker || (owner && owner !== state.parserWorker)) return
    stopReader(state.parserWorker)
    commit('clearPreview')
  },

  loadGcode ({ commit, state, rootState }, { file, gcode }: { file: AppFile, gcode: ArrayBuffer }) {
    cancelDownload(state)
    if (state.parserWorker) stopReader(state.parserWorker)
    commit('clearPreview')
    const generation = currentPrinterGeneration()
    const api = rootState.config.apiUrl
    const size = file.size ?? gcode.byteLength
    const diameter = Number(rootState.printer.printer.configfile?.settings?.extruder?.filament_diameter) || 1.75
    const config = rootState.config.uiSettings.gcodePreview
    let moves: Move[] = []
    const layers: Layer[] = []
    const parts: Part[] = []
    let worker: Worker
    const current = () => {
      if (state.parserWorker !== worker) return false
      if (generation === currentPrinterGeneration() && api === rootState.config.apiUrl) return true
      stopReader(worker)
      commit('clearPreview')
      return false
    }
    const failed = (reason = READ_ERROR) => {
      if (!current()) return
      stopReader(worker)
      commit('clearPreview', reason)
    }

    // Keep batches private until the file is complete. Vue sees one immutable
    // result and never walks the moves to make them reactive.
    const receive = (data: ParseGcodeWorkerClientMessage) => {
      if (!current()) return
      try {
        switch (data.action) {
          case 'progress':
            commit('setParserProgress', data.filePosition)
            return
          case 'moves':
            if (!data.start) moves = new Array(data.total)
            unpackMoves(data.data, moves, data.start)
            break
          case 'layers':
            for (const layer of data.layers) layers.push(Object.freeze(layer))
            break
          case 'outline':
            if (data.continuation) parts[parts.length - 1].polygon.push(...data.points)
            else parts.push(Object.freeze({ polygon: data.points }))
            break
          case 'result': {
            if (!moves.length) return failed('')
            stopReader(worker)
            const { paths, maxFlow, peakFlow } = data
            Object.freeze(paths.print)
            if (paths.motion) Object.freeze(paths.motion)
            commit('setPreview', {
              moves: publish(moves),
              layers: publish(layers),
              parts: publish(parts),
              paths: Object.freeze(paths),
              maxFlow,
              peakFlow,
              parserProgress: size,
              parserWorker: null
            })
            if (config.hideSinglePartBoundingBox && parts.length <= 1) commit('setViewerState', { showParts: false })
            return
          }
          default: return failed()
        }
        worker.postMessage({ action: 'next' })
      } catch {
        failed()
      }
    }
    try {
      worker = startReader({ action: 'parse', gcode, diameter }, receive, failed)
      commit('setPreview', { file, parserWorker: worker })
    } catch {
      commit('clearPreview', READ_ERROR)
    }
  }
}
