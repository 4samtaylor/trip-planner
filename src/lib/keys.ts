/* Keys that go into doc paths. No imports, so the unit tests can load this file on its own. */
/* A stable key for a candidate, so the same place added twice lands on the same entry. */
export const candKey = (s: { placeId?: string; ideaId?: string; name: string }) => {
  const raw = s.ideaId ? 'i_' + s.ideaId : s.placeId ? 'g_' + s.placeId : 'n_' + s.name.toLowerCase()
  /* Letters we can't keep in a path (東京, café) would all collapse to dashes, so two names could share a key. A short hash keeps them apart. */
  return raw.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 70) + (/[^\x00-\x7F]/.test(raw) ? '-' + fnv8(raw) : '')
}
export function fnv8(text: string): string {
  let h = 0x811c9dc5
  for (const b of new TextEncoder().encode(text)) { h ^= b; h = Math.imul(h, 0x01000193) }
  return (h >>> 0).toString(16).padStart(8, '0')
}

