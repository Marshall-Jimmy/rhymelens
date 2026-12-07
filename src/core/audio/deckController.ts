/**
 * 双 deck 切歌控制器。
 *
 * 目标：任何时刻最多两轨；稳定态只留一轨；pending/fading 失败、暂停、连切
 * 都必须有明确收尾，绝不留下「UI 是新歌、旧轨还在后台响」的幽灵状态。
 *
 * 播放器本身（WaveSurfer）由调用方注入，控制器只关心生命周期和引用交接。
 */
import { crossfade, type FadeHandle } from './transition'

export type DeckKey = 'a' | 'b'

export type Deck = {
  key: DeckKey
  /** 由控制器在 spawn 时写入，用于丢弃过期回调 */
  gen?: number
  /** 防止 ready 重入导致重复 play */
  started?: boolean
  play: () => Promise<void>
  pause: () => void
  setVolume: (v: number) => void
  getVolume: () => number
  destroy: () => void
  getCurrentTime: () => number
}

export type DeckEvent = 'ready' | 'error' | 'play' | 'pause' | 'finish' | 'timeupdate'

export type ControllerHooks = {
  /** 创建一条轨；调用方负责 load(src) 并把 ready/error 回调转发给 controller */
  create: (key: DeckKey, volume: number, gen: number) => Deck
  onActiveChange?: (deck: Deck | null) => void
  /** 仅当前 generation 的 deck 就绪时回调，用于设置时长 / audioState */
  onDeckReady?: (deck: Deck) => void
  onError?: (message: string) => void
  onPlayState?: (playing: boolean) => void
  onTime?: (t: number) => void
  onFinish?: () => void
  crossfadeSeconds?: number
}

type Phase = 'stable' | 'loading' | 'fading'

export class DeckController {
  private decks: Partial<Record<DeckKey, Deck>> = {}
  private activeKey: DeckKey | null = null
  private gen = 0
  private phase: Phase = 'stable'
  private desiredPlaying = false
  private pendingSrc = ''
  private activeSrc = ''
  private fade: FadeHandle | null = null

  constructor(private hooks: ControllerHooks) {}

  getPhase() {
    return this.phase
  }

  active(): Deck | null {
    return this.activeKey ? this.decks[this.activeKey] ?? null : null
  }

  currentSrc() {
    return this.activeSrc
  }

  pending() {
    return this.pendingSrc
  }

  isPlayingWanted() {
    return this.desiredPlaying
  }

  /** 开始加载一首歌；play=false 时只装载不自动播 */
  requestSong(src: string, play: boolean) {
    const gen = ++this.gen
    this.pendingSrc = src
    this.desiredPlaying = play
    this.cancelFade()

    const from = this.active()
    if (!from) {
      const deck = this.spawn('a', 1, gen)
      this.activeKey = 'a'
      this.activeSrc = src
      this.activate(deck)
      this.phase = 'stable'
      // 不在 ready 之前调 play：否则它会在切换后被当成过期轨把自己销毁
      return
    }

    const toKey: DeckKey = this.activeKey === 'a' ? 'b' : 'a'
    const stale = this.decks[toKey]
    if (stale) {
      stale.destroy()
      delete this.decks[toKey]
    }
    const incoming = this.spawn(toKey, play ? 0 : 1, gen)
    this.phase = 'loading'
    // incoming 就绪前绝不换 active / wave.instance：旧轨仍是唯一受控目标
  }

  /** 播放器事件总入口；只有当前 generation 的 active deck 能改全局状态 */
  event(deck: Deck, type: DeckEvent, payload?: number | Error) {
    if (type === 'ready') {
      // 过期轨的 ready 直接回收；注意别误删同槽位的新轨
      if (deck.gen !== this.gen) {
        deck.destroy()
        if (this.decks[deck.key] === deck) delete this.decks[deck.key]
        return
      }
      this.onReady(deck)
      return
    }
    if (deck.gen !== this.gen) return
    const isActive = this.activeKey === deck.key && this.decks[deck.key] === deck
    if (type === 'error') {
      this.abortTransition(typeof payload === 'string' ? payload : (payload as Error)?.message)
      return
    }
    if (!isActive) return
    if (type === 'play') {
      this.desiredPlaying = true
      this.hooks.onPlayState?.(true)
    } else if (type === 'pause') {
      this.desiredPlaying = false
      this.hooks.onPlayState?.(false)
      // 转场中用户按暂停：立刻收尾，不让旧轨继续响
      if (this.phase !== 'stable') this.abortTransition()
    } else if (type === 'finish') {
      this.hooks.onFinish?.()
    } else if (type === 'timeupdate' && typeof payload === 'number') {
      this.hooks.onTime?.(payload)
    }
  }

  toggle() {
    const deck = this.active()
    // 暂停期间换过歌：再按播放时补装目标曲目，而不是复活旧轨
    if (!deck || (this.pendingSrc && this.pendingSrc !== this.activeSrc && !this.desiredPlaying)) {
      this.requestSong(this.pendingSrc || this.activeSrc, true)
      return
    }
    if (this.desiredPlaying) {
      this.desiredPlaying = false
      if (this.phase !== 'stable') this.abortTransition()
      else deck.pause()
    } else {
      this.desiredPlaying = true
      void this.playDeck(deck, deck.gen ?? this.gen)
    }
  }

  /** 失败 / 再次切换 / 暂停时的统一收尾 */
  abortTransition(reason?: string) {
    this.gen++
    this.cancelFade()
    const active = this.active()
    const incomingKey: DeckKey = active?.key === 'a' ? 'b' : 'a'
    const incoming = this.decks[incomingKey]
    if (incoming) {
      incoming.destroy()
      delete this.decks[incomingKey]
    }
    if (active) {
      active.setVolume(1)
      active.pause()
    }
    this.phase = 'stable'
    this.desiredPlaying = false
    this.hooks.onPlayState?.(false)
    if (reason) this.hooks.onError?.(reason)
  }

  destroy() {
    this.gen++
    this.cancelFade()
    for (const [key, deck] of Object.entries(this.decks)) {
      if (deck) deck.destroy()
      delete this.decks[key as DeckKey]
    }
    this.activeKey = null
    this.activate(null)
    this.phase = 'stable'
  }

  private spawn(key: DeckKey, volume: number, gen: number): Deck {
    const deck = this.hooks.create(key, volume, gen)
    deck.gen = gen
    deck.setVolume(volume)
    this.decks[key] = deck
    return deck
  }

  private activate(deck: Deck | null) {
    this.hooks.onActiveChange?.(deck)
  }

  private cancelFade() {
    this.fade?.cancel()
    this.fade = null
  }

  private onReady(deck: Deck) {
    if (this.decks[deck.key] !== deck || deck.gen !== this.gen) {
      // 过期 deck 直接回收；同槽位可能已经换成更新的轨，不能误删
      deck.destroy()
      if (this.decks[deck.key] === deck) delete this.decks[deck.key]
      return
    }
    this.hooks.onDeckReady?.(deck)
    if (!this.active() || this.activeKey === deck.key) {
      // 首曲，或用户没在切歌时的重复 ready
      this.activeKey = deck.key
      this.activate(deck)
      this.activeSrc = this.pendingSrc
      this.phase = 'stable'
      if (this.desiredPlaying && !deck.started) void this.playDeck(deck, deck.gen ?? this.gen)
      return
    }
    if (!this.desiredPlaying) {
      // 只是预装：立刻交接，不留两条轨
      this.handoff(deck)
      return
    }
    void this.playDeck(deck, deck.gen ?? this.gen)
  }

  private async playDeck(deck: Deck, gen: number) {
    deck.started = true
    try {
      await deck.play()
    } catch (e: any) {
      if (gen !== this.gen) return
      this.abortTransition(e?.message || '音频播放失败')
      return
    }
    if (gen !== this.gen || this.decks[deck.key] !== deck) {
      // 期间又切了歌。若它仍是当前 active（作为 outgoing），绝不能销毁，
      // 否则旧轨会在新轨 ready 前凭空消失。
      if (this.active() === deck) return
      deck.pause()
      deck.destroy()
      if (this.decks[deck.key] === deck) delete this.decks[deck.key]
      return
    }
    if (this.activeKey === deck.key) return
    const from = this.active()
    if (!from || !this.desiredPlaying) {
      this.handoff(deck)
      return
    }

    // 交接引用：歌词 / 小窗 / 快捷键立刻指向新轨
    this.activeKey = deck.key
    this.activeSrc = this.pendingSrc
    this.activate(deck)
    this.phase = 'fading'
    this.fade = crossfade(
      (v) => from.setVolume(v),
      (v) => deck.setVolume(v),
      () => this.desiredPlaying,
      this.hooks.crossfadeSeconds,
      () => {
        if (gen !== this.gen) return
        from.destroy()
        delete this.decks[from.key]
        this.fade = null
        this.phase = 'stable'
      },
    )
  }

  private handoff(deck: Deck) {
    const from = this.active()
    this.activeKey = deck.key
    this.activeSrc = this.pendingSrc
    this.activate(deck)
    if (from && from.key !== deck.key) {
      from.destroy()
      delete this.decks[from.key]
    }
    deck.setVolume(1)
    this.phase = 'stable'
  }
}
