/* Turning notifications on. One calm card on Home after the first change from someone else, and a switch in Settings.
   On an iPhone the site has to be on the Home Screen first, so the card shows those two steps instead. */
import { useState } from 'react'
import { Bell, BellOff, PlusSquare, Share } from 'lucide-react'
import { useStore } from '../store'

function InstallSteps() {
  return <ol className="install" aria-label="How to add this to your Home Screen">
    <li><span className="install-i"><Share size={20} aria-hidden /></span><b>1. Tap Share</b><small>In Safari’s toolbar.</small></li>
    <li><span className="install-i"><PlusSquare size={20} aria-hidden /></span><b>2. Add to Home Screen</b><small>Then open the trip from there.</small></li>
  </ol>
}

export function PushCard({ onLater }: { onLater: () => void }) {
  const s = useStore()
  const friend = s.friend ? s.nameOf(s.friend) : 'your friend'
  const [how, setHow] = useState(false)
  const ios = s.push === 'needs-install'
  return <div className="hcard pushcard" data-push={s.push}>
    <span className="push-ic" aria-hidden><Bell size={18} /></span>
    <div className="push-t">
      <b>Know when {friend} changes something</b>
      <small>{ios ? 'Add this to your Home Screen first (iOS 16.4 or later).' : 'One short summary, never a stream.'}</small>
    </div>
    <div className="push-a">
      {s.push === 'ask' && <button type="button" className="btn pri sm" onClick={() => { void s.enablePush() }}>Turn on</button>}
      {ios && <button type="button" className="btn sm" aria-expanded={how} onClick={() => setHow(!how)}>How?</button>}
      <button type="button" className="btn quiet sm" onClick={onLater}>{ios ? 'Got it' : 'Not now'}</button>
    </div>
    {ios && how && <InstallSteps />}
  </div>
}

/* The same choice, in Settings. Hidden entirely when the site was built without a push key. */
export function PushSetting() {
  const s = useStore()
  if (!s.pushConfigured) return null
  return <section className="panel set" data-push-setting={s.push}>
    <h3>Notifications</h3>
    {s.push === 'on' ? <>
      <p className="g-sub">On for this trip on this device. You get one short summary when someone else changes things.</p>
      <div className="g-actions"><button type="button" className="btn" onClick={() => { void s.disablePush() }}><BellOff size={15} aria-hidden />Turn off</button></div>
    </> : s.push === 'needs-install' ? <>
      <p className="g-sub">On iPhone, notifications work once this site is on your Home Screen (iOS 16.4 or later).</p>
      <InstallSteps />
    </> : s.push === 'blocked' ? <p className="g-sub">Notifications are blocked for this site. Allow them in your browser’s site settings, then come back.</p>
      : s.push === 'unsupported' ? <p className="g-sub">This browser can’t show notifications from websites.</p>
        : <>
          <p className="g-sub">Get one short summary when someone else changes the plan. At most one every couple of minutes.</p>
          <div className="g-actions"><button type="button" className="btn pri" onClick={() => { void s.enablePush() }}><Bell size={15} aria-hidden />Turn on notifications</button></div>
        </>}
  </section>
}
