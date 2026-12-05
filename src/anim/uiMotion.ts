import gsap from 'gsap'

/**
 * 统一的交互动效层：hover / 按下 / 选中 / 弹层入场全部交给 GSAP。
 * 用事件委托，不给每个按钮挂监听；只动 transform / opacity，走合成层。
 */

const INTERACTIVE = [
  'button',
  '[role="button"]',
  '.mrow',
  '.ch',
  '.rhyme__btn',
  '.offset__btn',
  '.set-tab',
  '.set-preset',
  '.markbar__dot',
  '.markbar__tool',
  '.track',
].join(',')

const PANELS = '.menu, .set-pop, .modal, .modal-mask, .rhyme__pop, .offset__pop, .markbar'

const reduceMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

function interactive(el: Element | null): HTMLElement | null {
  if (!(el instanceof HTMLElement)) return null
  const hit = el.closest<HTMLElement>(INTERACTIVE)
  if (!hit || hit.matches(':disabled')) return null
  // 歌词整行不参与 hover 位移，只有编辑态的单字参与
  if (hit.classList.contains('lyric-line')) return null
  if (hit.classList.contains('ch') && !hit.closest('[data-edit="true"]')) return null
  return hit
}

export function installUiMotion(): () => void {
  if (reduceMotion()) return () => {}

  const hovered = new WeakSet<HTMLElement>()
  let pressed: HTMLElement | null = null
  const tweens = new Set<gsap.core.Tween>()

  const run = (target: HTMLElement, vars: gsap.TweenVars) => {
    const tw = gsap.to(target, { overwrite: 'auto', force3D: true, ...vars })
    tweens.add(tw)
    tw.eventCallback('onComplete', () => tweens.delete(tw))
    return tw
  }

  const settle = (el: HTMLElement) => {
    const on = hovered.has(el)
    run(el, {
      y: on ? -1 : 0,
      scale: on ? 1.015 : 1,
      duration: on ? 0.22 : 0.28,
      ease: 'power2.out',
    })
  }

  const onOver = (e: PointerEvent) => {
    const el = interactive(e.target as Element)
    if (!el || hovered.has(el)) return
    // 在同一个按钮内部移动（比如移到 svg 上）不重复触发
    if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return
    hovered.add(el)
    run(el, { y: -1, scale: 1.015, duration: 0.22, ease: 'power2.out' })
  }

  const onOut = (e: PointerEvent) => {
    const el = interactive(e.target as Element)
    if (!el) return
    if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return
    hovered.delete(el)
    settle(el)
  }

  const onDown = (e: PointerEvent) => {
    const el = interactive(e.target as Element)
    if (!el || e.button !== 0) return
    pressed = el
    run(el, { scale: 0.965, y: 0, duration: 0.1, ease: 'power2.out' })
  }

  const onUp = () => {
    // pointerup 可能落在按钮外，只处理按下时记住的那一个
    if (pressed) settle(pressed)
    pressed = null
  }

  // 选中态：data-on / data-active 等属性变化时给一个短促的回弹
  const onSelect = new MutationObserver((records) => {
    for (const r of records) {
      const el = r.target
      if (!(el instanceof HTMLElement)) continue
      const active =
        el.dataset.on === 'true' ||
        el.dataset.active === 'true' ||
        el.dataset.open === 'true' ||
        el.getAttribute('aria-pressed') === 'true' ||
        el.getAttribute('aria-expanded') === 'true'
      if (!active) continue
      const tw = gsap.fromTo(
        el,
        { scale: 0.92 },
        {
          scale: hovered.has(el) ? 1.015 : 1,
          duration: 0.42,
          ease: 'back.out(2.6)',
          overwrite: 'auto',
          force3D: true,
        },
      )
      tweens.add(tw)
      tw.eventCallback('onComplete', () => tweens.delete(tw))
    }
  })

  // 弹层入场：portal 节点挂到 body 时由 GSAP 接管，不再用 CSS animation
  const onPanel = new MutationObserver((records) => {
    for (const r of records) {
      for (const node of Array.from(r.addedNodes)) {
        if (!(node instanceof HTMLElement)) continue
        const list: HTMLElement[] = []
        if (node.matches(PANELS)) list.push(node)
        if (node.childElementCount) {
          node.querySelectorAll<HTMLElement>(PANELS).forEach((n) => list.push(n))
        }
        for (const el of list) {
          // 从锚点方向「长出来」：面板用 data-origin 标注锚点相对位置，
          // 例如 up 弹层锚在左下角，就用 left bottom 作 transform-origin。
          const origin = el.dataset.origin || 'top center'
          gsap.set(el, { transformOrigin: origin })
          const tw = gsap.fromTo(
            el,
            { opacity: 0, scale: 0.94 },
            {
              opacity: 1,
              scale: 1,
              duration: 0.22,
              ease: 'power2.out',
              overwrite: 'auto',
              force3D: true,
              clearProps: 'transform,transformOrigin',
            },
          )
          tweens.add(tw)
          tw.eventCallback('onComplete', () => tweens.delete(tw))
        }
      }
    }
  })

  document.addEventListener('pointerover', onOver)
  document.addEventListener('pointerout', onOut)
  document.addEventListener('pointerdown', onDown)
  document.addEventListener('pointerup', onUp)
  document.addEventListener('pointercancel', onUp)
  onSelect.observe(document.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ['data-on', 'data-active', 'data-open', 'aria-pressed', 'aria-expanded'],
  })
  onPanel.observe(document.body, { subtree: true, childList: true })

  return () => {
    document.removeEventListener('pointerover', onOver)
    document.removeEventListener('pointerout', onOut)
    document.removeEventListener('pointerdown', onDown)
    document.removeEventListener('pointerup', onUp)
    document.removeEventListener('pointercancel', onUp)
    onSelect.disconnect()
    onPanel.disconnect()
    tweens.forEach((t) => t.kill())
    tweens.clear()
  }
}
