import type { OptimizeResult, Stop } from '../types'

/**
 * Optimize stop order. Strategy:
 * 1) If coordinates available for origin+stops, try OSRM /trip (solves TSP, fast, road-aware).
 * 2) Fallback: nearest-neighbor + 2-opt using haversine distances (works offline, no API).
 *
 * OSRM public demo server: https://router.project-osrm.org (fair-use; no heavy production traffic).
 */
interface Point { lat: number; lng: number }

const toRad = (v: number) => (v * Math.PI) / 180
export function haversineKm(a: Point, b: Point): number {
  const R = 6371
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)))
}

function routeDistanceKm(order: number[], points: Point[], origin: Point, roundTrip: boolean): number {
  let dist = 0
  let prev = origin
  for (const idx of order) {
    dist += haversineKm(prev, points[idx])
    prev = points[idx]
  }
  if (roundTrip && order.length > 0) dist += haversineKm(prev, origin)
  return dist
}

function nearestNeighbor(points: Point[], origin: Point, roundTrip: boolean): number[] {
  const remaining = points.map((_, i) => i)
  const order: number[] = []
  let prev = origin
  while (remaining.length) {
    let bestPos = 0
    let bestDist = Infinity
    for (let i = 0; i < remaining.length; i++) {
      const d = haversineKm(prev, points[remaining[i]])
      if (d < bestDist) { bestDist = d; bestPos = i }
    }
    const [next] = remaining.splice(bestPos, 1)
    order.push(next)
    prev = points[next]
  }
  // simple 2-opt improvement
  return twoOpt(order, points, origin, roundTrip)
}

function twoOpt(order: number[], points: Point[], origin: Point, roundTrip: boolean): number[] {
  const n = order.length
  if (n < 3) return order
  let best = order.slice()
  let bestDist = routeDistanceKm(best, points, origin, roundTrip)
  let improved = true
  while (improved) {
    improved = false
    for (let i = 0; i < n - 1; i++) {
      for (let k = i + 1; k < n; k++) {
        const candidate = best.slice(0, i).concat(best.slice(i, k + 1).reverse(), best.slice(k + 1))
        const d = routeDistanceKm(candidate, points, origin, roundTrip)
        if (d + 1e-6 < bestDist) { best = candidate; bestDist = d; improved = true }
      }
    }
  }
  return best
}

async function tryOsrmTrip(
  origin: Point,
  stops: Stop[],
  roundTrip: boolean
): Promise<OptimizeResult | null> {
  const coords = [origin, ...stops.map((s) => ({ lat: s.lat!, lng: s.lng! }))]
  const coordStr = coords.map((c) => `${c.lng},${c.lat}`).join(';')
  // radiuses: allow snapping up to 1000m; if a point can't snap OSRM errors.
  const radiuses = coords.map(() => '1000').join(';')
  const source = 'first'
  const destination = roundTrip ? 'first' : 'last'
  const roundtrip = roundTrip ? 'true' : 'false'
  const url = `https://router.project-osrm.org/trip/v1/driving/${coordStr}?source=${source}&destination=${destination}&roundtrip=${roundtrip}&steps=false&geometries=geojson&overview=full&radiuses=${radiuses}`
  const res = await fetch(url)
  if (!res.ok) return null
  const data = await res.json()
  if (data.code !== 'Ok' || !data.trips?.[0] || !data.waypoints) return null

  const trip = data.trips[0]
  // waypoints[].waypoint_index gives the position in the optimized trip for each input coordinate.
  // Input 0 is origin; inputs 1..n are stops in original order.
  const waypointIndices: number[] = data.waypoints.map((wp: { waypoint_index: number }) => wp.waypoint_index)
  const stopOrder = stops
    .map((stop, i) => ({ stop, tripPos: waypointIndices[i + 1] as number }))
    .sort((a, b) => a.tripPos - b.tripPos)
    .map((x) => x.stop)

  const geometry: [number, number][] = (trip.geometry.coordinates as [number, number][]).map(
    ([lng, lat]: [number, number]) => [lat, lng]
  )
  return {
    orderedStops: stopOrder,
    totalDistanceKm: trip.distance / 1000,
    totalDurationMin: trip.duration / 60,
    geometry
  }
}

export async function optimizeRoute(opts: {
  origin?: Point
  stops: Stop[]
  roundTrip: boolean
}): Promise<OptimizeResult> {
  const { origin, stops, roundTrip } = opts
  const geocoded = stops.filter((s) => s.lat != null && s.lng != null)
  const ungeocoded = stops.filter((s) => s.lat == null || s.lng == null)

  if (geocoded.length === 0) {
    // Nothing to optimize spatially; keep as-is.
    return { orderedStops: stops.slice(), totalDistanceKm: 0, totalDurationMin: 0, geometry: [] }
  }

  // shortcut: OSRM demo rejects >100 coords (origin + 100 stops = TooBig), so skip it and use local 2-opt; upgrade: self-host OSRM for large routes.
  if (origin && geocoded.length <= 99) {
    try {
      const osrm = await tryOsrmTrip(origin, geocoded, roundTrip)
      if (osrm) {
        // Append ungeocoded stops at the end (user must geocode them)
        return { ...osrm, orderedStops: [...osrm.orderedStops, ...ungeocoded] }
      }
    } catch {
      /* fall through to local */
    }
  }

  // Local fallback (nearest-neighbor + 2-opt)
  const points = geocoded.map((s) => ({ lat: s.lat!, lng: s.lng! }))
  const originPoint = origin ?? points[0]
  const order = nearestNeighbor(points, originPoint, roundTrip)
  const orderedStops = order.map((i) => geocoded[i])
  const totalDistanceKm = routeDistanceKm(order, points, originPoint, roundTrip)
  // rough ETA: 28 km/h urban average
  const totalDurationMin = (totalDistanceKm / 28) * 60
  // simple straight-line geometry
  const geometry: [number, number][] = []
  let prev = originPoint
  for (const s of orderedStops) {
    geometry.push([prev.lat, prev.lng], [s.lat!, s.lng!])
    prev = { lat: s.lat!, lng: s.lng! }
  }
  if (roundTrip && orderedStops.length > 0) geometry.push([prev.lat, prev.lng], [originPoint.lat, originPoint.lng])
  return { orderedStops: [...orderedStops, ...ungeocoded], totalDistanceKm, totalDurationMin, geometry }
}

export function formatKm(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`
}
export function formatMin(min: number): string {
  if (min < 60) return `${Math.round(min)} min`
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return `${h} h ${m} min`
}
