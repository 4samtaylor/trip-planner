export type Vote = 'yes' | 'maybe' | 'pass'
export type Slot = 'bfast' | 'am' | 'lunch' | 'pm' | 'dinner' | 'eve'
export type Length = 'short' | 'long' | '2w' | 'dates'
export type Season = 'spring' | 'summer' | 'autumn' | 'winter'
export type Stamp = { updatedBy?: string; updatedAt?: number; updatedKind?: string }

/* What we keep from a map search, so later views never have to ask again. */
export type Spot = {
  placeId?: string; name: string; lat?: number; lng?: number
  address?: string; rating?: number; ratings?: number; price?: number
  mapsUrl?: string; type?: string; website?: string
  hours?: string[]                       // "Monday: 9 AM to 5 PM", for the detail view
  open?: [number, number, number][]      // [weekday, opens, closes] in minutes, when known
  types?: string[]; country?: string
  summary?: string; locality?: string
}

export type Place = Stamp & {
  id: string; name: string; city: string; type: string; by?: string
  note?: string; url?: string; status?: string; order?: number
  website?: string; summary?: string; noPlace?: boolean
  cost?: number | null; date?: string; time?: string; booking?: string; bookedBy?: string
  votes?: Record<string, Vote | null>
  must?: Record<string, boolean | null>
  day?: number | null; slot?: Slot | null; slotOrder?: number | null
  placeId?: string; lat?: number; lng?: number; address?: string; rating?: number; ratings?: number; price?: number; mapsUrl?: string
}
export type Leg = { from: string; to: string; date: string; who?: string[] }
export type Trip = Stamp & {
  name?: string
  start?: string | null; end?: string | null; route?: string
  budget?: number | null; travelers?: number | null
  extras?: Record<string, number | null>
  length?: Length | null; season?: Season | null; month?: number | null
  flyIn?: string | null; flyOut?: string | null
  flightPlan?: Leg[] | null
  guide?: Record<string, 'done' | 'skipped' | null>
  cityPicks?: Record<string, Record<string, boolean | null>>
  /* v5 */
  createdBy?: string | null
  nameAuto?: boolean | null                       // the name was made up from the destination, so it can follow it
  dest?: { name: string; placeId?: string; lat?: number; lng?: number; country?: string } | null
  wizard?: { step?: number; done?: boolean | null } | null
  est?: { hotel?: number | null; food?: number | null; fun?: number | null; local?: number | null } | null
  /* v6 */
  nights?: number | null
  v6?: number | null
  later?: Record<string, boolean | null> | null
}
export type Stay = {
  placeId?: string; name: string; lat?: number; lng?: number; address?: string
  rating?: number; ratings?: number; url?: string; mapsUrl?: string
  price?: number | null; confirmation?: string; bookedBy?: string; checkin?: string; checkout?: string
}
export type ShortItem = { name: string; lat?: number; lng?: number; rating?: number; ratings?: number; price?: number; url?: string; address?: string; by?: string; votes?: Record<string, Vote | null> }
export type Stop = Stamp & {
  id: string; city: string; order?: number; nights?: number
  area?: string | null; stay?: Stay | string | null; stayUrl?: string | null
  sideTrips?: string[]; notes?: string | null
  placeId?: string; lat?: number; lng?: number; country?: string
  shortlist?: Record<string, ShortItem | null>
  pace?: 'relaxed' | 'balanced' | 'packed' | null
}
/* One idea for a slot that isn't on the saved list: a place from the map that one of you put forward. */
export type Cand = Spot & { ideaId?: string; by?: string; at?: number; votes?: Record<string, Vote | null> }
export type SlotPlan = { chosen?: string | null; candidates?: Record<string, Cand | null> }
export type Day = Stamp & { id: string; city?: string; stay?: string; notes?: string | null; plans?: string; forward?: boolean | null; slotNotes?: Record<string, string | null>; slots?: Record<string, SlotPlan | null> }
export type Booking = Stamp & { id: string; owner?: string | null; status?: 'todo' | 'booked' | null; code?: string; cost?: number | null; when?: string; note?: string
  /* A pasted stay booking: what the confirmation said. */
  name?: string; address?: string; from?: string; to?: string; checkin?: string; checkout?: string; door?: string; wifi?: string; arrival?: string; amount?: number | null; currency?: string; url?: string; kind?: 'hotel' | 'airbnb' }
export type Flight = Stamp & { id: string; from: string; to: string; date: string; airline?: string; number?: string; departTime?: string; arriveTime?: string; price?: number | null; priceIsTotal?: boolean; code?: string; bookedBy?: string; order?: number }
export type Person = { id: string; name?: string; color?: string; homeAirport?: string | null; onboarded?: boolean | null }
export type MapsConfig = { apiKey?: string | null; mapId?: string | null }
export type Expense = Stamp & { id: string; what?: string; amount?: number; paidBy?: string; split?: 'even' | 'payer' | 'other'; at?: number }
export type Comment = { id: string; target?: string; placeId?: string; by?: string; text?: string; at?: number; mentions?: string[] }
/* One doc per thing reacted to: who left which tapback. */
export type Reactions = { id: string } & Record<string, string | null>
export type Item = Stamp & { id: string; text: string; group?: string; done?: boolean; order?: number }
/* An open question. With options it is a poll; `a` is the answer once it is locked in. */
export type Q = Stamp & { id: string; q: string; a?: string | null; order?: number; options?: string[]; votes?: Record<string, number | null>; by?: string; at?: number; dec?: string | null }
export type Seen = { id: string; at?: number }

/* Three places in v6: Trip (the map, the rail and one decision), Days, Wallet. Old trip and stop links land on Trip. */
export type View = { name: 'home' } | { name: 'trip' } | { name: 'stop'; id: string } | { name: 'days'; id: string; day?: number } | { name: 'wallet' } | { name: 'chat' }
export type TabId = 'home' | 'days' | 'wallet' | 'chat'
export const tabOf = (v: View): TabId => (v.name === 'wallet' ? 'wallet' : v.name === 'days' ? 'days' : v.name === 'chat' ? 'chat' : 'home')
/* A chat message. A poll is a question doc (decisions/q…) the message points at. */
export type ChatMsg = { id: string; by?: string; at?: number; text?: string; mentions?: string[]; poll?: string | null }
export type SheetId = 'book' | 'pack' | 'check' | 'settings' | 'trips' | 'polls' | 'people' | null
