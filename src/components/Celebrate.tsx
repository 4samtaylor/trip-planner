/* Small wins. A check for a lock-in, a heart burst when you both want something, a little confetti for the big ones.
   Pure CSS, short, and still (just the words) when motion is turned down. */
import { Check, Heart } from 'lucide-react'
import { useStore } from '../store'

const BITS = Array.from({ length: 14 }, (_, i) => i)
export function Confetti() {
  return <span className="confetti" aria-hidden>{BITS.map(i => <i key={i} style={{ ['--i' as any]: i, ['--x' as any]: ((i * 53) % 100) - 50, ['--r' as any]: (i * 97) % 360 }} />)}</span>
}
export default function Celebrate() {
  const { celebration: c } = useStore()
  if (!c) return <div className="cel-live sr" role="status" aria-live="polite" />
  return <div className={'cel ' + c.kind} key={c.id} role="status" aria-live="polite" data-cel={c.kind}>
    {c.kind === 'match' ? <span className="cel-in">
      <span className="cel-heart" aria-hidden><Heart size={34} fill="currentColor" />{[0, 1, 2, 3, 4, 5].map(i => <i key={i} style={{ ['--a' as any]: i * 60 + 'deg' }} />)}</span>
      <b>It’s a match!</b>{c.text && <span>You both want {c.text}</span>}
    </span>
      : <span className="cel-in">
        {c.kind === 'confetti' && <Confetti />}
        <span className="cel-check" aria-hidden><Check size={22} strokeWidth={3.5} /></span>
        {c.text && <b>{c.text}</b>}
      </span>}
  </div>
}
/* A button that turns into a check for a beat when you commit to something. */
export function LockBtn({ children, onLock, disabled, className, done }: { children: React.ReactNode; onLock: () => void; disabled?: boolean; className?: string; done?: boolean }) {
  return <button type="button" className={(className || 'btn pri big') + ' lockbtn' + (done ? ' done' : '')} disabled={disabled || done} onClick={onLock}>
    <span className="lock-l">{children}</span><span className="lock-c" aria-hidden><Check size={20} strokeWidth={3.5} /></span>
  </button>
}
