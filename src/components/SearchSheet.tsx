/* One place to type a search on a phone: a full screen with the field on top, one hint line under it, and the results
   as a plain list. Nothing floats over anything. The caller mounts it with flushSync inside the tap and focuses the
   field in the same tick, because that is the only way iOS Safari raises the keyboard. */
import { useEffect, useLayoutEffect, useRef } from 'react'
import type { ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, X } from 'lucide-react'

export const isPhone = () => { try { return matchMedia('(max-width: 719px)').matches } catch { return false } }

/* Fit a full-screen sheet to what is actually visible, so its list ends where the keyboard begins. */
export function useVisualHeight(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    const el = ref.current
    if (!vv || !el) return
    const fit = () => { el.style.height = Math.round(vv.height) + 'px'; el.style.top = Math.round(vv.offsetTop) + 'px' }
    fit()
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit)
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit) }
  }, [ref])
}

export function SearchSheet({ label, hint, value, onChange, onClose, onKeyDown, inputRef, placeholder, listId, children }: {
  label: string; hint: string; value: string; onChange: (v: string) => void; onClose: () => void
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void
  inputRef: RefObject<HTMLInputElement | null>; placeholder?: string; listId?: string; children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  useVisualHeight(box)
  useEffect(() => { const prev = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = prev } }, [])
  return createPortal(<div className="ssheet" ref={box} role="dialog" aria-modal="true" aria-label={label} data-search-sheet>
    <div className="ssheet-top">
      <button type="button" className="icon-btn" aria-label="Back" onClick={onClose}><ArrowLeft size={22} /></button>
      <input ref={inputRef} className="ssheet-in" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder || label} aria-label={label}
        role="combobox" aria-expanded="true" aria-controls={listId} inputMode="search" enterKeyHint="search" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } else onKeyDown?.(e) }} />
      {value && <button type="button" className="icon-btn" aria-label="Clear" onPointerDown={e => e.preventDefault()} onClick={() => { onChange(''); inputRef.current?.focus() }}><X size={20} /></button>}
    </div>
    <p className="ssheet-hint">{hint}</p>
    {/* Rows are chosen on click; holding the pointer down must not take focus (and the keyboard) away first. */}
    <div className="ssheet-list" id={listId} role="listbox" onPointerDown={e => { if ((e.target as HTMLElement).closest('button')) e.preventDefault() }}>{children}</div>
  </div>, document.body)
}
