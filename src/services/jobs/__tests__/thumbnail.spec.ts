import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import { cloudState } from '@/services/muon-cloud/state'
import { cancelQueuedThumbnail, clearRemoteThumbnails, jobThumbnailPath, MAX_CACHED, MAX_HELD, MAX_READING, MAX_TRIES, remoteJobThumbnail, remotePrinterKey, remoteThumbnails, retryFailedThumbnails, RETRY_AFTER_MS, thumbnailKey, trimThumbnails } from '../thumbnail'

const meta = {
  thumbnails: [
    { width: 32, height: 32, size: 900, relative_path: '.thumbs/a-32x32.png' },
    { width: 300, height: 300, size: 9000, relative_path: '.thumbs/a-300x300.png' }
  ]
}

const createObjectURL = URL.createObjectURL
// jsdom has neither object-URL function.
URL.revokeObjectURL = URL.revokeObjectURL ?? (() => {})

afterEach(() => {
  vi.useRealTimers()
  clearRemoteThumbnails()
  URL.createObjectURL = createObjectURL
})

describe('where a job thumbnail lives', () => {
  it('is beside the job, in its own folder', () => {
    expect(jobThumbnailPath(meta, 'Harry/Parts')).toBe('/server/files/gcodes/Harry/Parts/.thumbs/a-300x300.png')
    expect(jobThumbnailPath(meta, '')).toBe('/server/files/gcodes/.thumbs/a-300x300.png')
  })

  it('encodes # and ? in names, which would cut the address short', () => {
    const odd = { thumbnails: [{ width: 300, height: 300, size: 1, relative_path: '.thumbs/a #1?-300x300.png' }] }
    expect(jobThumbnailPath(odd, 'My Parts #2')).toBe('/server/files/gcodes/My%20Parts%20%232/.thumbs/a%20%231%3F-300x300.png')
  })

  it('is empty when the file has no thumbnail', () => {
    expect(jobThumbnailPath({ thumbnails: [] }, 'x')).toBe('')
    expect(jobThumbnailPath({}, 'x')).toBe('')
  })
})

describe('a job thumbnail over the remote route', () => {
  // One file name printed in two versions (sliced again, same name): History asks for both, again on every redraw.
  it('stops reading when two versions of one file are both shown', async () => {
    let n = 0
    URL.createObjectURL = vi.fn(() => `blob:${n++}`)
    URL.revokeObjectURL = vi.fn()
    const read = vi.fn(async () => new Blob(['png']))
    for (let draw = 0; draw < 20; draw++) {
      remoteJobThumbnail('p1', '/v.png', 1, read)
      remoteJobThumbnail('p1', '/v.png', 2, read)
      await new Promise(resolve => setTimeout(resolve))
    }
    expect(read.mock.calls.length).toBeLessThanOrEqual(3)
    expect(remoteJobThumbnail('p1', '/v.png', 1, read)).toMatch(/^blob:/)
    expect(remoteJobThumbnail('p1', '/v.png', 2, read)).toMatch(/^blob:/)
  })

  it('is fetched as bytes through the transport, once, and shown from an object URL', async () => {
    // A plain <img src> pointed at https://muon-cloud.invalid and never loaded (5 Nov 2026).
    URL.createObjectURL = vi.fn(() => 'blob:thumb-1')
    const read = vi.fn(async () => new Blob(['png']))
    expect(remoteJobThumbnail('p1', '/server/files/gcodes/Harry/.thumbs/a.png', 5, read)).toBe('')
    expect(remoteJobThumbnail('p1', '/server/files/gcodes/Harry/.thumbs/a.png', 5, read)).toBe('')
    await vi.waitFor(() => expect(remoteJobThumbnail('p1', '/server/files/gcodes/Harry/.thumbs/a.png', 5, read)).toBe('blob:thumb-1'))
    expect(read).toHaveBeenCalledTimes(1)
    expect(read).toHaveBeenCalledWith('/server/files/gcodes/Harry/.thumbs/a.png')
  })

  it('does not ask again when the printer says the picture is not there', async () => {
    const read = vi.fn(async () => { throw Object.assign(new Error('HTTP 404'), { response: { status: 404 } }) })
    remoteJobThumbnail('p1', '/x.png', 1, read)
    await vi.waitFor(() => expect(remoteThumbnails.urls['p1|/x.png|1']).toBeNull())
    expect(remoteJobThumbnail('p1', '/x.png', 1, read)).toBe('')
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('asks again after a dropped read, and shows the picture once one succeeds', async () => {
    vi.useFakeTimers()
    URL.createObjectURL = vi.fn(() => 'blob:second-try')
    const read = vi.fn()
      .mockRejectedValueOnce(new Error('stream closed'))
      .mockResolvedValue(new Blob(['png']))
    remoteJobThumbnail('p1', '/y.png', 1, read)
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS + 10)
    expect(remoteJobThumbnail('p1', '/y.png', 1, read)).toBe('')
    await vi.advanceTimersByTimeAsync(10)
    expect(remoteJobThumbnail('p1', '/y.png', 1, read)).toBe('blob:second-try')
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('gives up after a few tries, and stays empty', async () => {
    vi.useFakeTimers()
    const read = vi.fn(async () => { throw new Error('stream closed') })
    for (let i = 0; i < MAX_TRIES; i++) {
      remoteJobThumbnail('p1', '/z.png', 1, read)
      await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS + 10)
    }
    expect(remoteJobThumbnail('p1', '/z.png', 1, read)).toBe('')
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS * 3)
    expect(read).toHaveBeenCalledTimes(MAX_TRIES)
  })

  it('reads only a few pictures at once', async () => {
    let open = 0
    let peak = 0
    const release: Array<() => void> = []
    const read = vi.fn(() => new Promise<Blob>((resolve) => {
      open++
      peak = Math.max(peak, open)
      release.push(() => { open--; resolve(new Blob(['png'])) })
    }))
    URL.createObjectURL = vi.fn(() => 'blob:x')
    for (let i = 0; i < MAX_READING + 3; i++) remoteJobThumbnail('p1', `/q${i}.png`, 1, read)
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(MAX_READING))
    release.splice(0).forEach(r => r())
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(MAX_READING + 3))
    release.splice(0).forEach(r => r())
    expect(peak).toBe(MAX_READING)
  })

  it('revokes the old picture when the file changed, and keeps only the new one', async () => {
    let n = 0
    URL.createObjectURL = vi.fn(() => `blob:v${++n}`)
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const read = vi.fn(async () => new Blob(['png']))
    remoteJobThumbnail('p1', '/f.png', 1, read)
    await vi.waitFor(() => expect(remoteJobThumbnail('p1', '/f.png', 1, read)).toBe('blob:v1'))
    remoteJobThumbnail('p1', '/f.png', 2, read)
    await vi.waitFor(() => expect(remoteJobThumbnail('p1', '/f.png', 2, read)).toBe('blob:v2'))
    expect(revoke).toHaveBeenCalledWith('blob:v1')
    expect(Object.keys(remoteThumbnails.urls)).toEqual([thumbnailKey('p1', '/f.png', 2)])
    revoke.mockRestore()
  })

  it('reads each of 350 pictures once while they are all shown, redraw after redraw', async () => {
    let n = 0
    URL.createObjectURL = vi.fn(() => `blob:m${++n}`)
    const read = vi.fn(async () => new Blob(['png']))
    const draw = () => Array.from({ length: 350 }, (_, i) => remoteJobThumbnail('p1', `/m${i}.png`, 1, read))
    await vi.waitFor(() => expect(draw().every(url => url !== '')).toBe(true), { timeout: 20000 })
    expect(read).toHaveBeenCalledTimes(350)
    for (let tick = 0; tick < 5; tick++) {
      expect(draw().every(url => url !== '')).toBe(true)
      await new Promise(resolve => setTimeout(resolve))
    }
    expect(read).toHaveBeenCalledTimes(350)
  }, 30000)

  // A real component, so a redraw asks again for what it shows, and only for that.
  it('never blanks a picture on screen in a list of 1,200, and reads one let go only once when it comes back', async () => {
    let n = 0
    URL.createObjectURL = vi.fn(() => `blob:v${++n}`)
    const reads = new Map<string, number>()
    const read = vi.fn(async (path: string) => {
      reads.set(path, (reads.get(path) ?? 0) + 1)
      return new Blob(['png'])
    })
    const list = (folder: string) => Array.from({ length: 1200 }, (_, i) => `/${folder}/${i}.png`)
    const vm = new Vue({
      data: { shown: list('a') },
      computed: {
        urls (): string[] {
          return (this as any).shown.map((path: string) => remoteJobThumbnail('p1', path, 1, read))
        }
      }
    }) as any
    vm.$watch('urls', () => {})
    const whole = () => vi.waitFor(() => expect(vm.urls.every((url: string) => url !== '')).toBe(true), { timeout: 20000 })
    const steady = async () => {
      const before = read.mock.calls.length
      for (let tick = 0; tick < 5; tick++) {
        await new Promise(resolve => setTimeout(resolve))
        expect(vm.urls.every((url: string) => url !== '')).toBe(true)
      }
      expect(read).toHaveBeenCalledTimes(before)
    }

    await whole()
    expect(read).toHaveBeenCalledTimes(1200)
    await steady()

    for (const folder of ['b', 'a']) {
      vm.shown = list(folder)
      trimThumbnails()
      await whole()
      await steady()
      // Only what is on screen is over the limit: nothing of the other folder is left.
      expect(Object.keys(remoteThumbnails.urls)).toHaveLength(1200)
    }
    expect(Math.max(...reads.values())).toBe(2)
    expect(read).toHaveBeenCalledTimes(3600)

    // Scrolled to a part of the folder: the rest is off screen, and is cut back.
    vm.shown = list('a').slice(0, 20)
    trimThumbnails()
    await new Promise(resolve => setTimeout(resolve))
    expect(Object.keys(remoteThumbnails.urls)).toHaveLength(MAX_CACHED)
    expect(MAX_CACHED).toBeLessThan(MAX_HELD)
    expect(vm.urls.every((url: string) => url !== '')).toBe(true)
    vm.$destroy()
  }, 90000)

  it('keeps a bounded number of pictures once a list is left, revoking the oldest', async () => {
    let n = 0
    URL.createObjectURL = vi.fn(() => `blob:c${++n}`)
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const read = vi.fn(async () => new Blob(['png']))
    for (let i = 0; i < MAX_CACHED + 5; i++) {
      remoteJobThumbnail('p1', `/c${i}.png`, 1, read)
      await vi.waitFor(() => expect(remoteJobThumbnail('p1', `/c${i}.png`, 1, read)).not.toBe(''))
    }
    expect(revoke).not.toHaveBeenCalled()
    trimThumbnails()
    await Vue.nextTick()
    expect(Object.keys(remoteThumbnails.urls)).toHaveLength(MAX_CACHED)
    expect(revoke).toHaveBeenCalledTimes(5)
    expect(revoke).toHaveBeenCalledWith('blob:c1')
    revoke.mockRestore()
  }, 30000)

  it('gives a picture that gave up another go when Jobs is opened again', async () => {
    const read = vi.fn()
      .mockRejectedValue(Object.assign(new Error('HTTP 500'), { response: { status: 500 } }))
    vi.useFakeTimers()
    for (let i = 0; i < MAX_TRIES; i++) {
      remoteJobThumbnail('p1', '/r.png', 1, read)
      await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS + 10)
    }
    expect(remoteThumbnails.urls[thumbnailKey('p1', '/r.png', 1)]).toBeNull()
    URL.createObjectURL = vi.fn(() => 'blob:back')
    read.mockResolvedValue(new Blob(['png']))
    retryFailedThumbnails()
    expect(remoteThumbnails.urls[thumbnailKey('p1', '/r.png', 1)]).toBeUndefined()
    remoteJobThumbnail('p1', '/r.png', 1, read)
    await vi.advanceTimersByTimeAsync(10)
    expect(remoteJobThumbnail('p1', '/r.png', 1, read)).toBe('blob:back')
  })

  it('drops a read that is still waiting for its turn when its row is gone', async () => {
    const release: Array<() => void> = []
    const read = vi.fn(() => new Promise<Blob>(resolve => release.push(() => resolve(new Blob(['png'])))))
    URL.createObjectURL = vi.fn(() => 'blob:x')
    for (let i = 0; i < MAX_READING + 2; i++) remoteJobThumbnail('p1', `/w${i}.png`, 1, read)
    expect(read).toHaveBeenCalledTimes(MAX_READING)
    cancelQueuedThumbnail(thumbnailKey('p1', `/w${MAX_READING}.png`, 1))
    release.splice(0).forEach(r => r())
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(MAX_READING + 1))
    expect(read).not.toHaveBeenCalledWith(`/w${MAX_READING}.png`)
    release.splice(0).forEach(r => r())
  })

  it('reads again when the file changed', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:new')
    const read = vi.fn(async () => new Blob(['png']))
    remoteJobThumbnail('p1', '/x.png', 1, read)
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    remoteJobThumbnail('p1', '/x.png', 2, read)
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  })
})

describe('reads still waiting their turn (KAN-721)', () => {
  /** Ten asked for: MAX_READING go out, the rest wait until one is done. */
  function ask (printer = remotePrinterKey()) {
    const done: Array<() => void> = []
    const read = vi.fn(() => new Promise<Blob>(resolve => { done.push(() => resolve(new Blob(['png']))) }))
    const draw = () => { for (let i = 0; i < 10; i++) remoteJobThumbnail(printer, `/p/${i}.png`, 1, read) }
    draw()
    const finish = async () => { done.splice(0).forEach(f => f()); await new Promise(resolve => setTimeout(resolve)) }
    return { read, draw, finish }
  }
  beforeEach(() => {
    let n = 0
    Object.assign(URL, { createObjectURL: vi.fn(() => `blob:w${++n}`), revokeObjectURL: vi.fn() })
  })
  afterEach(async () => {
    cloudState.account = null
    cloudState.activePrinterId = null
    await Vue.nextTick()
  })

  it('are given up when a list is left, and asked for again only if shown again', async () => {
    const { read, draw, finish } = ask()
    trimThumbnails()
    await finish()
    expect(read).toHaveBeenCalledTimes(MAX_READING)
    draw()
    expect(read).toHaveBeenCalledTimes(MAX_READING * 2)
    await finish()
    await finish()
  })

  it('never go out to the printer switched to', async () => {
    cloudState.activePrinterId = 'a'
    await Vue.nextTick()
    const { read, finish } = ask()
    cloudState.activePrinterId = 'b'
    await finish()
    expect(read).toHaveBeenCalledTimes(MAX_READING)
  })

  it.each([['signing out', null], ['another account', { id: 'two' }]])('and every picture goes on %s', async (_, next) => {
    cloudState.account = { id: 'one' } as never
    await Vue.nextTick()
    const { read, finish } = ask()
    await finish()
    await finish()
    await finish()
    expect(Object.keys(remoteThumbnails.urls)).toHaveLength(10)
    cloudState.account = next as never
    await Vue.nextTick()
    expect(Object.keys(remoteThumbnails.urls)).toHaveLength(0)
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(10)
    expect(read).toHaveBeenCalledTimes(10)
  })
})

describe('a picture still on its way at sign-out (KAN-721)', () => {
  it('is not kept when it arrives', async () => {
    const made = vi.fn(() => 'blob:late')
    URL.createObjectURL = made
    cloudState.account = { id: 'one' } as never
    await Vue.nextTick()
    let arrive!: (blob: Blob) => void
    remoteJobThumbnail(remotePrinterKey(), '/p/late.png', 1, () => new Promise(resolve => { arrive = resolve }))
    cloudState.account = null
    await Vue.nextTick()
    arrive(new Blob(['png']))
    await new Promise(resolve => setTimeout(resolve))
    expect(made).not.toHaveBeenCalled()
    expect(Object.keys(remoteThumbnails.urls)).toEqual([])
  })
})

describe('a name from the printer', () => {
  it('cannot lead out of its folder', () => {
    expect(jobThumbnailPath({ thumbnails: [{ relative_path: '../../config/x.png' }] }, 'a/..')).toBe('/server/files/gcodes/a/config/x.png')
  })
})
