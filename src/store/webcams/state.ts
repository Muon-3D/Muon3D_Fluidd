import type { WebcamsState } from './types'

export const defaultState = (): WebcamsState => {
  return {
    webcams: [],
    activeWebcam: 'all',
    listed: false
  }
}

export const state = defaultState()
