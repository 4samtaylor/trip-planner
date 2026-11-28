/* Small helpers for feel: a light tap on phones that support it, view transitions, and list items that glide to their new place. */
import { useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'

export const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false } }
/* A tiny buzz for a lock-in. Only where the device offers it; never on desktop, never when motion is turned down. */
export function haptic(ms: number | number[] = 10) {
  try { if (!reducedMotion() && typeof navigator.vibrate === 'function') navigator.vibrate(ms) } catch { /* no haptics here */ }
}
/* Swap screens with the View Transitions API where there is one. Elsewhere the CSS cross-fade does the work. */
export function withTransition(run: () => void) {
  const d = document as any
  if (reducedMotion() || typeof d.startViewTransition !== 'function') { run(); return }
  try { d.startViewTransition(() => { flushSync(run) }) } catch { run() }
}

/* FLIP: remember where each keyed child was, and after a change slide it from there. New children fade in. */
export function useFlip<T extends HTMLElement>(dep: unknown) {
  const ref = useRef<T>(null)
  const boxes = useRef(new Map<string, DOMRect>())
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const kids = [...el.children] as HTMLElement[]
    const next = new Map<string, DOMRect>()
    const quiet = reducedMotion()
    for (const k of kids) {
      const id = k.dataset.flip
      if (!id) continue
      const now = k.getBoundingClientRect()
      next.set(id, now)
      if (quiet || typeof k.animate !== 'function') continue
      const was = boxes.current.get(id)
      if (!was) { if (boxes.current.size) k.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }); continue }
      const dx = was.left - now.left, dy = was.top - now.top
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) k.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' })
    }
    boxes.current = next
  }, [dep])
  return ref
}
