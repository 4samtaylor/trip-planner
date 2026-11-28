import { useEffect, useRef, useState } from 'react'

type Props = {
  value?: string | number | null
  onSave: (v: string) => void
  multi?: boolean; placeholder?: string; type?: string; ro?: boolean; list?: string
  label?: string; className?: string; min?: string; max?: string; rows?: number
}

/* A text field that saves once, when you leave it. Typing never writes. */
export function Field({ value, onSave, multi, placeholder, type, ro, list, label, className, min, max, rows }: Props) {
  const str = value == null ? '' : String(value)
  const [v, setV] = useState(str)
  const focused = useRef(false)
  useEffect(() => { if (!focused.current) setV(str) }, [str])
  const props = {
    value: v, placeholder, disabled: ro, className, 'aria-label': label,
    onFocus: () => { focused.current = true },
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV(e.target.value),
    onBlur: () => { focused.current = false; if (v !== str) onSave(v) },
  }
  if (multi) return <textarea {...props} rows={rows || 2} />
  return <input {...props} type={type || 'text'} list={list} min={min} max={max}
    inputMode={type === 'number' ? 'decimal' : undefined}
    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
}
