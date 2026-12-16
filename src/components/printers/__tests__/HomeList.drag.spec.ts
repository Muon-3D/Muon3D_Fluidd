import type Vue from 'vue'
import type { CreateElement } from 'vue'
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import HomeList from '../HomeList.vue'

// Plain component options (not Vue.extend), as the other specs do.
const RowStub = {
  name: 'HomeListRow',
  props: ['actions'],
  render (this: Vue, h: CreateElement) {
    return h('tr', { class: 'row-stub' })
  }
}

const tile = (key: string, cloud: boolean) => ({ key, name: key, entry: { cloud: cloud ? { id: key } : null } })

function make (canDrag: boolean) {
  return mount(HomeList, {
    propsData: {
      tiles: [tile('a', true), tile('b', false)],
      cardPropsFor: () => ({}),
      actionsFor: () => [],
      canDrag
    },
    stubs: { HomeListRow: RowStub }
  })
}

describe('HomeList drag between groups', () => {
  it('makes cloud rows draggable and forwards press and drag events with the tile', async () => {
    const w = make(true)
    const rows = w.findAll('.row-stub')
    expect(rows.at(0).attributes('draggable')).toBe('true')
    expect(rows.at(1).attributes('draggable')).toBe('false')
    await rows.at(0).trigger('mousedown')
    await rows.at(0).trigger('mouseup')
    await rows.at(0).trigger('dragstart')
    await rows.at(0).trigger('dragend')
    expect((w.emitted('press')![0][0] as { key: string }).key).toBe('a')
    expect(w.emitted('press-end')).toHaveLength(1)
    expect((w.emitted('drag-start')![0][0] as { key: string }).key).toBe('a')
    expect(w.emitted('drag-end')).toHaveLength(1)
  })

  it('is not draggable when grouping is off', () => {
    const w = make(false)
    expect(w.findAll('.row-stub').at(0).attributes('draggable')).toBe('false')
  })
})
