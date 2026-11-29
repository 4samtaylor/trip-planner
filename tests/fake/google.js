/* A stand-in for google.maps, for the browser tests. Deterministic places with real coordinates, a map that draws
   markers and lines as DOM so tests can see and click them, and a log of every billable call. No network. */
(() => {
  const CALLS = (window.__GCALLS = [])
  const log = (fn, req) => CALLS.push({ fn, req: JSON.parse(JSON.stringify(req || {}, (k, v) => (typeof v === 'function' ? undefined : v))) })
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }
  const rnd = seed => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }

  /* ---- a small world ---- */
  const REG = new Map()
  const reg = p => { REG.set(p.id, p); return p }
  const city = (id, name, lat, lng, country, cc, region) => reg({ id, name, lat, lng, types: ['locality', 'political'], primaryType: 'locality', address: `${name}, ${region ? region + ', ' : ''}${country}`, country: cc, secondary: (region ? region + ', ' : '') + country })
  const CITIES = [
    city('city_tokyo', 'Tokyo', 35.6812, 139.7671, 'Japan', 'JP'), city('city_kyoto', 'Kyoto', 35.0116, 135.7681, 'Japan', 'JP'), city('city_osaka', 'Osaka', 34.6937, 135.5023, 'Japan', 'JP'),
    city('city_hakone', 'Hakone', 35.2324, 139.1069, 'Japan', 'JP', 'Kanagawa'), city('city_hiroshima', 'Hiroshima', 34.3853, 132.4553, 'Japan', 'JP'), city('city_nara', 'Nara', 34.6851, 135.8048, 'Japan', 'JP'),
    city('city_kanazawa', 'Kanazawa', 36.5613, 136.6562, 'Japan', 'JP', 'Ishikawa'), city('city_nagoya', 'Nagoya', 35.1815, 136.9066, 'Japan', 'JP', 'Aichi'), city('city_kobe', 'Kobe', 34.6901, 135.1955, 'Japan', 'JP'),
    city('city_lisbon', 'Lisbon', 38.7223, -9.1393, 'Portugal', 'PT'), city('city_porto', 'Porto', 41.1579, -8.6291, 'Portugal', 'PT'), city('city_seville', 'Seville', 37.3891, -5.9845, 'Spain', 'ES'),
  ]
  const country = (cc, name, lat, lng) => reg({ id: 'country_' + cc.toLowerCase(), name, lat, lng, types: ['country', 'political'], primaryType: 'country', address: name, country: cc, secondary: 'Country' })
  const COUNTRIES = [country('JP', 'Japan', 36.2, 138.2), country('PT', 'Portugal', 39.6, -8), country('IT', 'Italy', 42.8, 12.6), country('ES', 'Spain', 40.2, -3.6)]
  const SIGHTS = [
    reg({ id: 'poi_fuji', name: 'Mount Fuji', lat: 35.3606, lng: 138.7274, types: ['tourist_attraction', 'natural_feature_x'], primaryType: 'tourist_attraction', address: 'Kitayama, Fujinomiya, Shizuoka, Japan', country: 'JP', secondary: 'Shizuoka, Japan', rating: 4.6, count: 12840, town: 'Fujinomiya', summary: 'Japan’s highest mountain, a snow-capped volcano with summit trails open in summer.' }),
    reg({ id: 'poi_shirakawa', name: 'Shirakawa-go', lat: 36.2578, lng: 136.9061, types: ['tourist_attraction'], primaryType: 'tourist_attraction', address: 'Ogimachi, Shirakawa, Gifu, Japan', country: 'JP', secondary: 'Gifu, Japan', rating: 4.5, count: 20100, town: 'Shirakawa', summary: 'A mountain village of steep thatched farmhouses.' }),
    reg({ id: 'poi_fushimi', name: 'Fushimi Inari Taisha', lat: 34.9671, lng: 135.7727, types: ['tourist_attraction', 'place_of_worship'], primaryType: 'tourist_attraction', address: '68 Fukakusa Yabunouchicho, Kyoto, Japan', country: 'JP', secondary: 'Kyoto, Japan', rating: 4.6, count: 71200 }),
    reg({ id: 'poi_skytree', name: 'Tokyo Skytree', lat: 35.7101, lng: 139.8107, types: ['tourist_attraction'], primaryType: 'tourist_attraction', address: '1 Chome-1-2 Oshiage, Sumida City, Tokyo, Japan', country: 'JP', secondary: 'Sumida City, Tokyo, Japan', rating: 4.4, count: 88000 }),
  ]
  const NAMES = {
    lodging: ['Grand Hotel', 'Garden Inn', 'Station Hotel', 'Ryokan Sakura', 'The Gate Hotel', 'Park Hotel', 'Onyado Nono', 'Hotel Granvia', 'Mitsui Garden Hotel', 'Citadines', 'Hotel Resol', 'Nest Hotel'],
    cafe: ['Morning Glass Coffee', 'Komeda Coffee', 'Bakery Pain Maison', 'Kissa Blue', 'Fuglen', 'Onibus Coffee', 'Bread and Espresso', 'Cafe Aaliya', 'Streamer Coffee', 'Sarutahiko Coffee', 'Le Petit Mec', 'Egg Things'],
    restaurant: ['Ichiran Ramen', 'Sushi Zanmai', 'Torikizoku', 'Tempura Tsunahachi', 'Gyukatsu Motomura', 'Afuri Ramen', 'Uobei Sushi', 'Izakaya Hanbey', 'Udon Shin', 'Tonkatsu Maisen', 'Menya Musashi', 'Yakitori Alley'],
    sight: ['City Museum of Art', 'Central Park', 'Old Town Shrine', 'Castle Gardens', 'Observation Deck', 'Craft Museum', 'Riverside Walk', 'Temple of the Golden Hall', 'Botanical Garden', 'History Museum'],
    bar: ['Bar High Five', 'The SG Club', 'Golden Lantern', 'Sake Bar Decibel', 'Jazz Spot Intro', 'Bar Trench', 'Whisky Library', 'Night Owl'],
  }
  const TYPE_OF = { lodging: 'lodging', cafe: 'cafe', restaurant: 'restaurant', sight: 'tourist_attraction', bar: 'bar' }
  const PRICE = ['INEXPENSIVE', 'MODERATE', 'MODERATE', 'EXPENSIVE']
  const nearestCity = (lat, lng) => CITIES.slice().sort((a, b) => Math.hypot(a.lat - lat, (a.lng - lng) * 0.8) - Math.hypot(b.lat - lat, (b.lng - lng) * 0.8))[0]
  /* The same centre and kind always give the same places, each within `radius` metres. */
  function gen(kind, center, radius, n, tag = '') {
    const c = nearestCity(center.lat, center.lng)
    const key = kind + '|' + center.lat.toFixed(3) + ',' + center.lng.toFixed(3) + '|' + tag
    const r = rnd(hash(key))
    const out = []
    for (let i = 0; i < n; i++) {
      const ang = r() * Math.PI * 2, d = (0.12 + 0.86 * r()) * radius
      const lat = center.lat + (d * Math.cos(ang)) / 111320, lng = center.lng + (d * Math.sin(ang)) / (111320 * Math.cos(center.lat * Math.PI / 180))
      const base = NAMES[kind][(hash(key) + i * 7) % NAMES[kind].length]
      const name = tag ? `${base} ${tag}` : kind === 'lodging' ? `${base} ${c.name}` : base
      const rating = Math.round((3.7 + r() * 1.2) * 10) / 10, count = Math.round(20 + r() * r() * 6000)
      const id = 'fk_' + hash(key + '#' + i).toString(36)
      out.push(reg({ id, name, lat, lng, types: [TYPE_OF[kind], 'point_of_interest'], primaryType: TYPE_OF[kind], address: `${1 + Math.floor(r() * 9)}-${1 + Math.floor(r() * 20)} ${c.name} ${['Chuo', 'Higashi', 'Nishi', 'Minami'][i % 4]}, ${c.name}`, country: c.country, rating, count, price: PRICE[Math.floor(r() * 4)], late: kind !== 'cafe' && i % 3 === 1, kind }))
    }
    return out
  }
  const kindFor = types => { const t = (types || []).join(' '); return /lodging|hotel/.test(t) ? 'lodging' : /cafe|bakery|coffee|breakfast/.test(t) ? 'cafe' : /bar|night/.test(t) ? 'bar' : /restaurant|food/.test(t) ? 'restaurant' : 'sight' }

  /* ---- Places (New) ---- */
  const LL = (lat, lng) => ({ lat: () => lat, lng: () => lng, toJSON: () => ({ lat, lng }) })
  const photo = (name, i) => ({ getURI: () => 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="hsl(${(hash(name) + i * 47) % 360} 30% 78%)"/><text x="16" y="220" font-family="sans-serif" font-size="14" fill="#18203a">${name.replace(/[<&]/g, '')} · photo ${i + 1}</text></svg>`) })
  class Place {
    constructor(o) { this.id = o.id; this._d = REG.get(o.id) }
    async fetchFields({ fields }) {
      log('fetchFields', { id: this.id, fields })
      const d = this._d
      if (!d) throw new Error('NOT_FOUND')
      const set = { id: () => { }, displayName: () => { this.displayName = d.name }, location: () => { this.location = LL(d.lat, d.lng) }, formattedAddress: () => { this.formattedAddress = d.address },
        rating: () => { this.rating = d.rating ?? null }, userRatingCount: () => { this.userRatingCount = d.count ?? null }, priceLevel: () => { this.priceLevel = d.price ?? null }, primaryType: () => { this.primaryType = d.primaryType },
        googleMapsURI: () => { this.googleMapsURI = 'https://maps.google.com/?cid=' + hash(d.id) }, types: () => { this.types = d.types }, addressComponents: () => { this.addressComponents = [...(d.town ? [{ types: ['locality', 'political'], shortText: d.town, longText: d.town }] : []), { types: ['country', 'political'], shortText: d.country, longText: d.country }] },
        editorialSummary: () => { this.editorialSummary = d.summary ? { text: d.summary } : null },
        websiteURI: () => { this.websiteURI = 'https://example.com/' + d.id },
        regularOpeningHours: () => {
          const open = d.late ? 11 : 7, close = d.kind === 'bar' ? 26 : 22
          const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
          this.regularOpeningHours = { weekdayDescriptions: days.map(x => `${x}: ${open}:00 AM to ${close > 24 ? close - 24 + ':00 AM' : close - 12 + ':00 PM'}`),
            periods: [0, 1, 2, 3, 4, 5, 6].map(day => ({ open: { day, hour: open, minute: 0 }, close: { day: close > 24 ? (day + 1) % 7 : day, hour: close % 24, minute: 0 } })) }
        },
        photos: () => { this.photos = [0, 1, 2].map(i => ({ ...photo(d.name, i), authorAttributions: [{ displayName: ['Aiko T', 'Ben R', 'Chie M'][i], uri: 'https://maps.google.com/maps/contrib/' + (100 + i) }] })) } }
      for (const f of fields) (set[f] || (() => { }))()
      return { place: this }
    }
    static async _list(list, fields) { const out = []; for (const d of list) { const p = new Place({ id: d.id }); const keep = CALLS.length; await p.fetchFields({ fields }); CALLS.length = keep; out.push(p) } return out }
    static async searchByText(req) {
      log('searchByText', req)
      const c = req.locationBias?.center || { lat: 35.68, lng: 139.76 }, radius = Math.min(req.locationBias?.radius || 3000, 3000)
      const q = String(req.textQuery || '').toLowerCase()
      if (/zzz|nothing here/.test(q)) return { places: [] }
      const kind = req.includedType ? kindFor([req.includedType]) : /hotel|ryokan|inn|hostel/.test(q) ? 'lodging' : /ramen|sushi|izakaya|yakitori|tempura|restaurant|food|seafood|italian|pizza|vegetarian/.test(q) ? 'restaurant' : /coffee|cafe|bakery|breakfast/.test(q) ? 'cafe' : /bar|sake|wine|cocktail|music/.test(q) ? 'bar' : 'sight'
      const tag = kind === 'lodging' ? (q.match(/hotels? in ([a-z ]+?),/)?.[1] || '').replace(/\b\w/g, m => m.toUpperCase()).replace(/ Or .*/, '') : ''
      let list = gen(kind, c, radius, Math.min(req.maxResultCount || 20, kind === 'lodging' ? 8 : 20), tag === nearestCity(c.lat, c.lng).name ? '' : tag)
      const word = q.match(/ramen|sushi|izakaya|yakitori|tempura/)?.[0]
      if (word) list = list.map((d, i) => reg({ ...d, id: d.id + '_' + word, name: (word === 'ramen' ? ['Ichiran Ramen', 'Afuri Ramen', 'Menya Musashi', 'Ramen Nagi', 'Tsuta Ramen'] : [word[0].toUpperCase() + word.slice(1) + ' ' + ['Hana', 'Kiku', 'Matsu', 'Take', 'Ume'][i % 5]])[i % (word === 'ramen' ? 5 : 1)] + (i >= 5 ? ' ' + (i - 3) : '') }))
      return { places: await Place._list(list, req.fields) }
    }
    static async searchNearby(req) {
      log('searchNearby', req)
      const c = req.locationRestriction.center, radius = req.locationRestriction.radius
      const types = req.includedPrimaryTypes || req.includedTypes || []
      if (window.__G_REJECT && types.some(t => window.__G_REJECT.includes(t))) throw new Error('INVALID_ARGUMENT: unsupported type')
      const kind = kindFor(types)
      return { places: await Place._list(gen(kind, c, radius, Math.min(req.maxResultCount || 20, radius > 1000 ? 14 : 9), radius > 1000 ? 'wide' : ''), req.fields) }
    }
  }
  class AutocompleteSessionToken { }
  const AutocompleteSuggestion = {
    async fetchAutocompleteSuggestions(req) {
      log('autocomplete', { input: req.input, hasToken: !!req.sessionToken })
      const q = String(req.input || '').toLowerCase()
      const pool = (req.includedPrimaryTypes || []).includes('country') ? COUNTRIES : [...CITIES, ...SIGHTS]
      const hits = pool.filter(d => d.name.toLowerCase().split(/\s+/).some(w => w.startsWith(q)) || d.name.toLowerCase().startsWith(q) || (q.includes('fuji') && d.id === 'poi_fuji'))
      return { suggestions: hits.slice(0, 5).map(d => ({ placePrediction: { placeId: d.id, text: { text: d.name + ', ' + d.secondary }, mainText: { text: d.name }, secondaryText: { text: d.secondary }, types: d.types, toPlace: () => new Place({ id: d.id }) } })) }
    },
  }

  /* ---- the map: a simple Mercator view drawn with DOM ---- */
  const TILE = 256
  const mx = lng => (lng + 180) / 360, my = lat => { const s = Math.sin(lat * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) }
  const ilat = y => { const n = Math.PI - 2 * Math.PI * y; return 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))) }
  const lit = p => (typeof p.lat === 'function' ? { lat: p.lat(), lng: p.lng() } : p)
  const MAPS = (window.__GMAPS = [])
  class GMap {
    constructor(el, o) {
      this.el = el; this.o = { ...o }; this.center = lit(o.center || { lat: 0, lng: 0 }); this.zoom = o.zoom ?? 3; this.items = new Set(); this.ls = {}
      el.classList.add('fk-map'); el.style.overflow = 'hidden'; el.style.background = '#e9eef6'
      el.innerHTML = '<div class="fk-land"></div><svg class="fk-lines" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"></svg><div class="fk-pois"></div><div class="fk-pins"></div><div style="position:absolute;right:8px;bottom:6px;font:10px sans-serif;color:#8c95b0;pointer-events:none">test map</div>'
      Object.assign(el.querySelector('.fk-land').style, { position: 'absolute', inset: '0', backgroundImage: 'linear-gradient(#dfe5f0 1px,transparent 1px),linear-gradient(90deg,#dfe5f0 1px,transparent 1px)', backgroundSize: '64px 64px', backgroundColor: '#f4f1ea' })
      el.addEventListener('click', e => {
        if (e.target.closest('.fk-pin')) return
        const poi = e.target.closest('.fk-poi')
        const r = el.getBoundingClientRect(), pt = this.unproject(e.clientX - r.left, e.clientY - r.top)
        const ev = poi ? { placeId: poi.dataset.id, latLng: LL(Number(poi.dataset.lat), Number(poi.dataset.lng)), stop() { } } : { latLng: LL(pt.lat, pt.lng), stop() { } }
        ;(this.ls.click || []).forEach(fn => fn(ev))
      })
      try { new ResizeObserver(() => this.draw()).observe(el) } catch { /* fine */ }
      MAPS.push(this); this.draw()
    }
    size() { const r = this.el.getBoundingClientRect(); return { w: r.width || 600, h: r.height || 400 } }
    project(p) { const ws = TILE * 2 ** this.zoom, { w, h } = this.size(); return { x: (mx(p.lng) - mx(this.center.lng)) * ws + w / 2, y: (my(p.lat) - my(this.center.lat)) * ws + h / 2 } }
    unproject(x, y) { const ws = TILE * 2 ** this.zoom, { w, h } = this.size(); return { lng: (mx(this.center.lng) + (x - w / 2) / ws) * 360 - 180, lat: ilat(my(this.center.lat) + (y - h / 2) / ws) } }
    addListener(ev, fn) { (this.ls[ev] ||= []).push(fn); return { remove: () => { this.ls[ev] = this.ls[ev].filter(f => f !== fn) } } }
    setOptions(o) { Object.assign(this.o, o); this.el.style.cursor = o.draggableCursor || '' }
    setCenter(c) { this.center = lit(c); this.draw() }
    panTo(c) { this.setCenter(c) }
    getCenter() { return LL(this.center.lat, this.center.lng) }
    setZoom(z) { this.zoom = z; this.draw() }
    getZoom() { return this.zoom }
    fitBounds(b, pad = 0) {
      const p = typeof pad === 'number' ? { top: pad, right: pad, bottom: pad, left: pad } : { top: 0, right: 0, bottom: 0, left: 0, ...pad }
      const { w, h } = this.size(), aw = Math.max(40, w - p.left - p.right), ah = Math.max(40, h - p.top - p.bottom)
      const dx = Math.max(1e-9, mx(b.e) - mx(b.w)), dy = Math.max(1e-9, my(b.s) - my(b.n))
      this.zoom = Math.max(1, Math.min(17, Math.floor(Math.log2(Math.min(aw / (dx * TILE), ah / (dy * TILE))) * 4) / 4))
      const ws = TILE * 2 ** this.zoom
      const cx = (mx(b.e) + mx(b.w)) / 2 + (p.right - p.left) / 2 / ws, cy = (my(b.s) + my(b.n)) / 2 + (p.bottom - p.top) / 2 / ws
      this.center = { lng: cx * 360 - 180, lat: ilat(cy) }
      this.fitted = (this.fitted || 0) + 1
      this.draw()
    }
    draw() {
      const pins = this.el.querySelector('.fk-pins'), svg = this.el.querySelector('.fk-lines'), pois = this.el.querySelector('.fk-pois')
      if (!pins) return
      const { w, h } = this.size()
      pois.innerHTML = ''
      for (const d of [...CITIES, ...SIGHTS]) {
        if (this.zoom < 4 && !['city_tokyo', 'city_lisbon'].includes(d.id)) continue
        const { x, y } = this.project(d)
        if (x < -40 || y < -20 || x > w + 40 || y > h + 20) continue
        const e = document.createElement('button')
        e.type = 'button'; e.className = 'fk-poi'; e.dataset.id = d.id; e.dataset.lat = d.lat; e.dataset.lng = d.lng; e.textContent = d.name; e.tabIndex = -1
        Object.assign(e.style, { position: 'absolute', left: x + 'px', top: y + 14 + 'px', transform: 'translateX(-50%)', font: (d.types.includes('locality') ? '600 12px' : '11px') + ' "Noto Sans",sans-serif', color: d.types.includes('locality') ? '#5d6477' : '#8a5208', background: 'none', border: '0', padding: '2px 4px', cursor: 'pointer', whiteSpace: 'nowrap', textShadow: '0 0 3px #fff,0 0 3px #fff' })
        pois.appendChild(e)
      }
      svg.innerHTML = ''; pins.innerHTML = ''
      for (const it of this.items) {
        if (it instanceof Circle) {
          const c = this.project(lit(it.o.center)), mpp = 40075016 * Math.cos(lit(it.o.center).lat * Math.PI / 180) / (TILE * 2 ** this.zoom)
          const el = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
          el.setAttribute('cx', c.x.toFixed(1)); el.setAttribute('cy', c.y.toFixed(1)); el.setAttribute('r', Math.max(3, it.o.radius / mpp).toFixed(1))
          el.setAttribute('fill', it.o.fillColor || '#000'); el.setAttribute('fill-opacity', it.o.fillOpacity ?? 0.1); el.setAttribute('stroke', it.o.strokeColor || '#000'); el.setAttribute('stroke-width', it.o.strokeWeight || 1)
          el.setAttribute('class', 'fk-circle')
          svg.appendChild(el)
          continue
        }
        if (it instanceof Polyline) {
          const pts = (it.o.path || []).map(p => this.project(lit(p)))
          if (pts.length < 2) continue
          const el = document.createElementNS('http://www.w3.org/2000/svg', 'polyline')
          el.setAttribute('points', pts.map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' '))
          el.setAttribute('fill', 'none')
          const dashed = !!it.o.icons
          el.setAttribute('stroke', dashed ? it.o.icons[0].icon.strokeColor : it.o.strokeColor || '#000')
          el.setAttribute('stroke-width', dashed ? 2.5 : it.o.strokeWeight || 2)
          el.setAttribute('stroke-opacity', dashed ? 0.7 : it.o.strokeOpacity ?? 1)
          if (dashed) el.setAttribute('stroke-dasharray', '5 7')
          el.setAttribute('stroke-linecap', 'round'); el.setAttribute('stroke-linejoin', 'round')
          el.setAttribute('class', dashed ? 'fk-air' : 'fk-route')
          svg.appendChild(el)
        } else {
          if (it instanceof AdvancedMarkerElement) {
            const { x, y } = this.project(lit(it.o.position)), c = it.o.content
            const e = document.createElement('button')
            e.type = 'button'; e.className = 'fk-pin fk-adv'; e.title = it.o.title || ''; e.dataset.title = it.o.title || ''; e.dataset.label = c.querySelector('span')?.textContent || ''; e.tabIndex = -1
            Object.assign(e.style, { position: 'absolute', left: x + 'px', top: y + 'px', transform: 'translate(-50%,-100%)', border: '0', padding: '0', background: 'none', zIndex: String(it.o.zIndex || 1) })
            e.appendChild(c)
            e.addEventListener('click', ev => { ev.stopPropagation(); (it.ls.click || []).forEach(fn => fn({})) })
            pins.appendChild(e)
            continue
          }
          const { x, y } = this.project(lit(it.o.position)), ic = it.o.icon || {}
          const sw = ic.scaledSize?.width || 24, sh = ic.scaledSize?.height || 24, ax = ic.anchor?.x ?? sw / 2, ay = ic.anchor?.y ?? sh / 2
          const e = document.createElement('button')
          e.type = 'button'; e.className = 'fk-pin'; e.title = it.o.title || ''; e.dataset.title = it.o.title || ''; e.dataset.label = it.o.label?.text || ''; e.tabIndex = -1
          Object.assign(e.style, { position: 'absolute', left: x - ax + 'px', top: y - ay + 'px', width: sw + 'px', height: sh + 'px', background: `url("${ic.url}") center/contain no-repeat`, border: '0', padding: '0', zIndex: String(it.o.zIndex || 1), cursor: 'pointer' })
          if (it.o.label) { const l = document.createElement('span'); l.textContent = it.o.label.text; Object.assign(l.style, { position: 'absolute', left: (ic.labelOrigin?.x ?? sw / 2) + 'px', top: (ic.labelOrigin?.y ?? sh / 2) + 'px', transform: 'translate(-50%,-50%)', color: it.o.label.color, font: `${it.o.label.fontWeight || 700} ${it.o.label.fontSize || '12px'} "Noto Sans",sans-serif`, pointerEvents: 'none' }); e.appendChild(l) }
          e.addEventListener('click', ev => { ev.stopPropagation(); (it.ls.click || []).forEach(fn => fn({})) })
          pins.appendChild(e)
        }
      }
    }
  }
  class Overlay {
    constructor(o) { this.o = { ...o }; this.ls = {}; this.map = null; if (o.map) this.setMap(o.map) }
    setMap(m) { if (this.map) { this.map.items.delete(this); this.map.draw() } this.map = m; if (m) { m.items.add(this); m.draw() } }
    addListener(ev, fn) { (this.ls[ev] ||= []).push(fn); return { remove() { } } }
  }
  class Marker extends Overlay { }
  class Polyline extends Overlay { }
  class Circle extends Overlay { }
  class AdvancedMarkerElement extends Overlay { set map(m) { this.setMap(m) } get map() { return this._m } setMap(m) { if (this._m) { this._m.items.delete(this); this._m.draw() } this._m = m; if (m) { m.items.add(this); m.draw() } } }
  class LatLngBounds {
    constructor() { this.n = -90; this.s = 90; this.e = -180; this.w = 180 }
    extend(p) { p = lit(p); this.n = Math.max(this.n, p.lat); this.s = Math.min(this.s, p.lat); this.e = Math.max(this.e, p.lng); this.w = Math.min(this.w, p.lng); return this }
    getCenter() { return LL((this.n + this.s) / 2, (this.e + this.w) / 2) }
  }
  class Size { constructor(w, h) { this.width = w; this.height = h } }
  class Point { constructor(x, y) { this.x = x; this.y = y } }

  window.__TP_FAKE_GOOGLE__ = { maps: { Map: GMap, Marker, Polyline, Circle, LatLngBounds, Size, Point, marker: { AdvancedMarkerElement }, places: { Place, AutocompleteSuggestion, AutocompleteSessionToken } } }
})()
