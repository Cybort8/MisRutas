import type { GeoResult, RouteState } from '../types'

const KEY = 'misrutas.v1'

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

function load(): Store {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Store
      // basic shape guard
      if (parsed && parsed.current && Array.isArray(parsed.saved)) return parsed
    }
  } catch {
    /* ignore corrupt storage */
  }
  return { current: emptyRoute(), saved: [], dark: true }
}

function save(store: Store): void {
  localStorage.setItem(KEY, JSON.stringify(store))
}

export const storage = {
  load,
  save,
  emptyRoute
}

const GEO_KEY = 'misrutas.geo.v1'

function loadGeo(): Record<string, GeoResult> {
  try {
    const raw = localStorage.getItem(GEO_KEY)
    return raw ? (JSON.parse(raw) as Record<string, GeoResult>) : {}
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
    const all = loadGeo()
    all[geoKey(address)] = result
    localStorage.setItem(GEO_KEY, JSON.stringify(all))
  }
}
