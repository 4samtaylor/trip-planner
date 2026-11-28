/* Keep the keyboard inside a dialog while it is open: focus moves in, Tab cycles within, and focus goes back
   to where it was when the dialog closes. */
import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'

const SEL = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
export function useFocusTrap(ref: RefObject<HTMLElement | null>) {
  /* Noted while rendering, before an autofocused field inside the dialog takes focus. */
  const opener = useRef<HTMLElement | null | undefined>(undefined)
  if (opener.current === undefined) opener.current = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const prev = opener.current
    const items = () => [...el.querySelectorAll<HTMLElement>(SEL)].filter(x => x.offsetParent !== null || x === document.activeElement)
    /* An autofocused field inside already has it. Otherwise the dialog itself takes focus, so a screen reader starts at its top. */
    if (!el.contains(document.activeElement)) { if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1'); try { el.focus({ preventScroll: true }) } catch { /* fine */ } }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const list = items()
      if (!list.length) { e.preventDefault(); return }
      const first = list[0], last = list[list.length - 1], cur = document.activeElement as HTMLElement | null
      if (!cur || !el.contains(cur) || cur === el) { e.preventDefault(); (e.shiftKey ? last : first).focus() }
      else if (e.shiftKey && cur === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('keydown', key); try { if (prev && prev !== document.body && document.contains(prev)) prev.focus({ preventScroll: true }) } catch { /* gone */ } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
