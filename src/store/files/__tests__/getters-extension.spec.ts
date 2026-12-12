import { createLocalVue } from '@vue/test-utils'
import { expect, it } from 'vitest'
import Vuex from 'vuex'
import { getters } from '../getters'
import { defaultState } from '../state'

createLocalVue().use(Vuex)

function storeWithFiles (path: string, filenames: string[]) {
  const state = defaultState()
  state.pathFiles[path] = {
    dirs: [],
    files: filenames.map(filename => ({ filename, modified: 0, size: 0 }))
  }

  return new Vuex.Store({
    modules: { files: { namespaced: true, state, getters } }
  })
}

it('lists a file named gcode without giving it a printable extension', () => {
  const store = storeWithFiles('gcodes', ['gcode', 'part.gcode'])
  const entries = store.getters['files/getDirectory']('gcodes')
  expect(entries).toMatchObject([
    { filename: 'gcode', extension: '' },
    { filename: 'part.gcode', extension: 'gcode' }
  ])
})

it('returns an empty extension when looking up a dotless file', () => {
  const store = storeWithFiles('gcodes', ['gcode'])
  expect(store.getters['files/getFile']('gcodes', 'gcode')).toMatchObject({ filename: 'gcode', extension: '' })
})

it('uses the complete dotless filename to find its timelapse thumbnail', () => {
  const store = storeWithFiles('timelapse', ['capture', 'captur.jpg', 'capture.jpg', 'normal.mp4', 'normal.jpg', 'trailing.', 'trailing.jpg'])
  const entries = store.getters['files/getDirectory']('timelapse')

  expect(entries).toEqual(expect.arrayContaining([
    expect.objectContaining({ filename: 'capture', thumbnails: [expect.objectContaining({ relative_path: 'capture.jpg' })] }),
    expect.objectContaining({ filename: 'normal.mp4', thumbnails: [expect.objectContaining({ relative_path: 'normal.jpg' })] }),
    expect.objectContaining({ filename: 'trailing.', thumbnails: [expect.objectContaining({ relative_path: 'trailing.jpg' })] })
  ]))
})
