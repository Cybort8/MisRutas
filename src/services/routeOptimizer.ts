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

function buildDistanceMatrix(points: Point[]): number[][] {
  return points.map((a) => points.map((b) => haversineKm(a, b)))
}

export function optimizeRoute2Opt(
  costMatrix: number[][],
  startIndex = 0,
  closedLoop = false
): number[] {
  const n = costMatrix.length;
  if (n <= 2) return Array.from({ length: n }, (_, i) => i);

  // 1. Semilla con Nearest Neighbor desde el origen
  const visited = new Array<boolean>(n).fill(false);
  const route: number[] = [startIndex];
  visited[startIndex] = true;

  while (route.length < n) {
    const current = route[route.length - 1];
    let nextCity = -1;
    let bestCost = Infinity;

    for (let candidate = 0; candidate < n; candidate++) {
      if (!visited[candidate] && costMatrix[current][candidate] < bestCost) {
        bestCost = costMatrix[current][candidate];
        nextCity = candidate;
      }
    }
    if (nextCity === -1) break;
    route.push(nextCity);
    visited[nextCity] = true;
  }

  // 2. Mejora local 2-opt (manteniendo fijo el origen en índice 0)
  const tourCost = (order: number[]): number => {
    let total = 0;
    for (let i = 0; i < order.length - 1; i++) {
      total += costMatrix[order[i]][order[i + 1]];
    }
    if (closedLoop && order.length > 1) {
      total += costMatrix[order[order.length - 1]][order[0]];
    }
    return total;
  };

  let improved = true;
  let bestOrder = [...route];
  let bestTotal = tourCost(bestOrder);

  while (improved) {
    improved = false;
    for (let i = 1; i < n - 1; i++) {
      for (let k = i + 1; k < n; k++) {
        const candidate = [
          ...bestOrder.slice(0, i),
          ...bestOrder.slice(i, k + 1).reverse(),
          ...bestOrder.slice(k + 1),
        ];
        const candidateCost = tourCost(candidate);
        if (candidateCost + 1e-6 < bestTotal) {
          bestOrder = candidate;
          bestTotal = candidateCost;
          improved = true;
        }
      }
    }
  }

  return bestOrder;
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
  const url = `https://router.project-osrm.org/trip/v1/driving/${coordStr}?source=${source}&destination=${destination}&roundtrip=${roundtrip}&steps=false&radiuses=${radiuses}`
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

  return {
    orderedStops: stopOrder,
    totalDistanceKm: trip.distance / 1000,
    totalDurationMin: trip.duration / 60
  }
}

function tourDistanceKmFromMatrix(order: number[], matrix: number[][], closedLoop: boolean): number {
  let total = 0
  for (let i = 0; i < order.length - 1; i++) total += matrix[order[i]][order[i + 1]]
  if (closedLoop && order.length > 1) total += matrix[order[order.length - 1]][order[0]]
  return total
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
    return { orderedStops: stops.slice(), totalDistanceKm: 0, totalDurationMin: 0 }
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

  // Local fallback (nearest-neighbor + 2-opt) usando matriz de distancias.
  // Con origen: índice 0 = origen (fijo), 1..n = paradas. Sin origen: solo paradas y se prueba cada inicio.
  const stopPoints = geocoded.map((s) => ({ lat: s.lat!, lng: s.lng! }))
  let order: number[]
  let totalDistanceKm = 0
  if (origin) {
    const points = [origin, ...stopPoints]
    const matrix = buildDistanceMatrix(points)
    const full = optimizeRoute2Opt(matrix, 0, roundTrip)
    order = full.slice(1).map((i) => i - 1) // quitar origen y mapear a índices de paradas
    totalDistanceKm = tourDistanceKmFromMatrix(full, matrix, roundTrip)
  } else {
    const matrix = buildDistanceMatrix(stopPoints)
    let best: number[] = []
    let bestDist = Infinity
    for (let start = 0; start < stopPoints.length; start++) {
      const candidate = optimizeRoute2Opt(matrix, start, roundTrip)
      const d = tourDistanceKmFromMatrix(candidate, matrix, roundTrip)
      if (d < bestDist) { bestDist = d; best = candidate }
    }
    order = best
    totalDistanceKm = bestDist
  }
  const orderedStops = order.map((i) => geocoded[i])
  // rough ETA: 28 km/h urban average
  const totalDurationMin = (totalDistanceKm / 28) * 60
  return { orderedStops: [...orderedStops, ...ungeocoded], totalDistanceKm, totalDurationMin }
}

export function formatKm(km: number): string {
  if (km < 0.995) return `${Math.round(km * 1000)} m`
  return `${km.toFixed(1)} km`
}
export function formatMin(min: number): string {
  const total = Math.round(min)
  if (total < 60) return `${total} min`
  const h = Math.floor(total / 60)
  const m = total % 60
  if (m === 0) return `${h} h`
  return `${h} h ${m} min`
}
