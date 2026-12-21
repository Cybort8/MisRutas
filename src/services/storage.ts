import type { GeoResult, RouteState, Stop } from '../types'

const KEY = 'misrutas.v1'
const GEO_KEY = 'misrutas.geo.v1'
const GEO_CACHE_MAX = 200

interface Store {
  current: RouteState
  saved: RouteState[]
  dark: boolean
}

const emptyRoute = (): RouteState => ({
  id: 'current',
  name: 'Mi ruta',
  originLabel: '',
  stops: [],
  roundTrip: false,
  createdAt: Date.now(),
  updatedAt: Date.now()
})

function asStop(v: unknown): Stop | null {
  if (!v || typeof v !== 'object') return null
  const s = v as Record<string, unknown>
  if (typeof s.id !== 'string' || typeof s.address !== 'string') return null
  const lat = typeof s.lat === 'number' && Number.isFinite(s.lat) ? s.lat : undefined
  const lng = typeof s.lng === 'number' && Number.isFinite(s.lng) ? s.lng : undefined
  return {
    id: s.id,
    address: s.address,
    note: typeof s.note === 'string' ? s.note : '',
    lat, lng,
    approximate: s.approximate === true ? true : undefined,
    status: s.status === 'done' ? 'done' : 'pending'
  }
}

function asRoute(v: unknown, fallbackId: string): RouteState {
  const base = emptyRoute()
  if (!v || typeof v !== 'object') return { ...base, id: fallbackId }
  const r = v as Record<string, unknown>
  const stops = Array.isArray(r.stops) ? r.stops.map(asStop).filter((s): s is Stop => s !== null) : []
  return {
    id: typeof r.id === 'string' ? r.id : fallbackId,
    name: typeof r.name === 'string' && r.name.trim() ? r.name : base.name,
    originLabel: typeof r.originLabel === 'string' ? r.originLabel : '',
    originLat: typeof r.originLat === 'number' && Number.isFinite(r.originLat) ? r.originLat : undefined,
    originLng: typeof r.originLng === 'number' && Number.isFinite(r.originLng) ? r.originLng : undefined,
    stops,
    roundTrip: r.roundTrip === true,
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : base.createdAt,
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : base.updatedAt
  }
}

function load(): Store {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Store>
      if (parsed && typeof parsed === 'object') {
        const current = asRoute(parsed.current, 'current')
        const saved = Array.isArray(parsed.saved)
          ? parsed.saved.map((r, i) => asRoute(r, `saved-${i}`))
          : []
        return { current, saved, dark: parsed.dark !== false }
      }
    }
  } catch {
    /* ignore corrupt storage */
  }
  return { current: emptyRoute(), saved: [], dark: true }
}

function save(store: Store): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(store))
  } catch {
    /* storage full or blocked; keep app usable without persistence */
  }
}

export const storage = {
  load,
  save,
  emptyRoute
}

function loadGeo(): Record<string, GeoResult> {
  try {
    const raw = localStorage.getItem(GEO_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, GeoResult> = {}
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue
      const g = v as Record<string, unknown>
      if (typeof g.lat === 'number' && typeof g.lng === 'number') {
        out[k] = { lat: g.lat, lng: g.lng, approximate: g.approximate === true ? true : undefined }
      }
    }
    return out
  } catch {
    return {}
  }
}

const geoKey = (address: string) => address.trim().toLowerCase()

export const geoCache = {
  get(address: string): GeoResult | undefined {
    return loadGeo()[geoKey(address)]
  },
  set(address: string, result: GeoResult): void {
    try {
      const all = loadGeo()
      all[geoKey(address)] = result
      const keys = Object.keys(all)
      if (keys.length > GEO_CACHE_MAX) {
        for (const k of keys.slice(0, keys.length - GEO_CACHE_MAX)) delete all[k]
      }
      localStorage.setItem(GEO_KEY, JSON.stringify(all))
    } catch {
      /* storage full or blocked; skip cache write */
    }
  }
}
