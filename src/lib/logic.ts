import type { Expense, Place, Vote } from './types'

export type Cat = 'both' | 'one' | 'talk' | 'open' | 'out'
export const CAT_ORDER: Cat[] = ['both', 'one', 'talk', 'open', 'out']
export const CAT_LABEL: Record<Cat, string> = {
  both: 'You both want these', one: 'One of you wants these', talk: 'Talk about these', open: 'Not decided yet', out: 'You both passed',
}

export const voteOf = (p: Place, id?: string | null): Vote | undefined => (id && p.votes?.[id]) || undefined
export const isMust = (p: Place, id?: string | null) => !!(id && p.must?.[id])
export const mustBy = (p: Place) => Object.keys(p.must || {}).filter(k => p.must?.[k])

/* Where two people stand on a place. A pass on someone's must-have is a split, never a drop. */
export function consensus(p: Place): Cat {
  const entries = Object.entries(p.votes || {}).filter(([, v]) => v) as [string, Vote][]
  const yes = entries.filter(([, v]) => v === 'yes').length
  const pass = entries.filter(([, v]) => v === 'pass')
  const stars = mustBy(p)
  if (stars.some(s => pass.some(([k]) => k !== s))) return 'talk'
  if (yes >= 2 && !pass.length) return 'both'
  if (yes >= 1 && pass.length) return 'talk'
  if (yes >= 1 || stars.length) return 'one'
  if (pass.length >= 2) return 'out'
  return 'open'
}
export const isSplit = (p: Place) => p.status !== 'Skip' && consensus(p) === 'talk'
export const bothYes = (p: Place) => consensus(p) === 'both'
/* "Picked" means it's going on the trip unless someone changes their mind. */
export const isPicked = (p: Place) => p.status !== 'Skip' && (p.status === 'Must-do' || p.status === 'Booked' || bothYes(p) || mustBy(p).length > 0)

export function byConsensus(a: Place, b: Place): number {
  const ca = CAT_ORDER.indexOf(consensus(a)), cb = CAT_ORDER.indexOf(consensus(b))
  if (ca !== cb) return ca - cb
  const ma = mustBy(a).length ? 0 : a.status === 'Must-do' ? 1 : 2, mb = mustBy(b).length ? 0 : b.status === 'Must-do' ? 1 : 2
  if (ma !== mb) return ma - mb
  return (a.order ?? 0) - (b.order ?? 0)
}

export const money = (n: number | null | undefined) => (n ? '$' + Math.round(n).toLocaleString('en-US') : '–')
export const money2 = (n: number) => '$' + (Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })

/* Positive: the other person owes me. Negative: I owe them. */
export function balance(expenses: Expense[], me: string | null): number {
  if (!me) return 0
  let net = 0
  for (const e of expenses) {
    const amt = Number(e.amount) || 0
    if (!amt || !e.paidBy) continue
    const owed = e.split === 'payer' ? 0 : e.split === 'other' ? amt : amt / 2
    net += e.paidBy === me ? owed : -owed
  }
  return Math.round(net * 100) / 100
}
