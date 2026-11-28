/* The screens when a trip can't open: a link that doesn't work, and no signal. */
import { CloudOff, KeyRound } from 'lucide-react'
import { useStore } from '../store'

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="gate"><div className="gate-card">
    <p className="gate-brand">Trip planner</p>
    {children}
  </div></div>
}

export function Denied() {
  const s = useStore()
  return <Shell>
    <span className="gate-ic warn"><KeyRound size={22} aria-hidden /></span>
    <h1>This link doesn’t open a trip</h1>
    <p className="gate-p">The link may be cut short or out of date. Ask for a fresh invite link and open it again.</p>
    <div className="gate-f"><button type="button" className="btn" onClick={() => s.leave()}>Try another link</button></div>
  </Shell>
}

export function Unreachable() {
  const s = useStore()
  return <Shell>
    <span className="gate-ic"><CloudOff size={22} aria-hidden /></span>
    <h1>Can’t reach the plan</h1>
    <p className="gate-p">You look offline, or the service is having a moment. Your plan is safe.</p>
    <div className="gate-f"><button type="button" className="btn pri" onClick={() => s.retry()}>Try again</button></div>
  </Shell>
}

