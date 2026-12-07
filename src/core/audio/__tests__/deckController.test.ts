import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DeckController, type Deck, type DeckKey } from '../deckController'

type Fake = Deck & { vol: number }

const makeDeck = (key: DeckKey): Fake => {
  const deck = {
    key,
    vol: 1,
    play: vi.fn(() => Promise.resolve()),
    pause: vi.fn(),
    setVolume: vi.fn((v: number): void => { deck.vol = v }),
    getVolume: (): number => deck.vol,
    destroy: vi.fn(),
    getCurrentTime: () => 0,
  } satisfies Fake
  return deck
}

let tick: ((now: number) => void) | undefined
let decks: Fake[]
let controller: DeckController
let errors: string[]
let playStates: boolean[]

beforeEach(() => {
  decks = []
  errors = []
  playStates = []
  vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
    tick = cb
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', () => {})
  controller = new DeckController({
    create: (key) => {
      const d = makeDeck(key)
      decks.push(d)
      return d
    },
    onError: (m) => errors.push(m),
    onPlayState: (playing) => playStates.push(playing),
    crossfadeSeconds: 1,
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const stablePlaying = () => {
  controller.requestSong('A', true)
  controller.event(decks[0], 'ready')
}

describe('DeckController', () => {
  it('首曲 ready 后稳定且只有一轨', () => {
    stablePlaying()
    expect(controller.getPhase()).toBe('stable')
    expect(controller.active()).toBe(decks[0])
    expect(decks).toHaveLength(1)
  })

  it('慢加载中暂停：incoming 被销毁，旧轨停止，不自动复播', () => {
    stablePlaying()
    controller.requestSong('B', true)
    expect(controller.getPhase()).toBe('loading')
    controller.toggle() // 用户按暂停
    expect(decks[1].destroy).toHaveBeenCalled()
    expect(decks[0].pause).toHaveBeenCalled()
    expect(controller.getPhase()).toBe('stable')
    expect(controller.active()).toBe(decks[0])
    expect(controller.isPlayingWanted()).toBe(false)
    expect(playStates).toEqual([false])
  })

  it('新轨 play 拒绝：abort 清理并上报错误', async () => {
    stablePlaying()
    controller.requestSong('B', true)
    decks[1].play = vi.fn(() => Promise.reject(new Error('play denied')))
    controller.event(decks[1], 'ready')
    await new Promise((r) => setTimeout(r, 0))
    await new Promise((r) => setTimeout(r, 0))
    expect(errors).toContain('play denied')
    expect(decks[1].destroy).toHaveBeenCalled()
    expect(decks[0].pause).toHaveBeenCalled()
    expect(controller.getPhase()).toBe('stable')
  })

  it('A→B→C 乱序 ready：过期 B 被回收，最终只留 C', async () => {
    stablePlaying()
    controller.requestSong('B', true)
    const b = decks[1]
    controller.requestSong('C', true)
    const c = decks[2]
    controller.event(b, 'ready')
    expect(b.destroy).toHaveBeenCalled()
    controller.event(c, 'ready')
    await new Promise((r) => setTimeout(r, 0))
    expect(controller.active()).toBe(c)
    tick?.(0)
    tick?.(2000)
    expect(decks[0].destroy).toHaveBeenCalled()
    expect(controller.getPhase()).toBe('stable')
  })

  it('fade 完成后旧轨销毁、phase 回到 stable', async () => {
    stablePlaying()
    controller.requestSong('B', true)
    controller.event(decks[1], 'ready')
    await new Promise((r) => setTimeout(r, 0))
    expect(controller.getPhase()).toBe('fading')
    tick?.(0)
    tick?.(2000)
    expect(controller.getPhase()).toBe('stable')
    expect(decks[0].destroy).toHaveBeenCalled()
    expect(controller.active()).toBe(decks[1])
  })

  it('destroy 清掉全部轨', () => {
    stablePlaying()
    controller.requestSong('B', true)
    controller.destroy()
    expect(decks.every((d) => (d.destroy as any).mock.calls.length > 0)).toBe(true)
    expect(controller.active()).toBeNull()
  })
})
