import type { GeoResult } from '../types'
import { geoCache } from './storage'

// Nominatim public endpoint (OSM). Usage policy: max ~1 req/s, identify the app via User-Agent/Referer.
const BASE = 'https://nominatim.openstreetmap.org/search'

// Departamento del Atlántico (Colombia). left,top,right,bottom (lon/lat)
const DEFAULT_VIEWBOX = '-75.35,11.05,-74.62,10.25'
// Radio aproximado (~3.3 km) cuando se sesga la búsqueda hacia un punto (p. ej. el origen).
const BIAS_RADIUS_DEG = 0.03

export const GEO_DELAY_MS = 1100 // Nominatim fair use: max ~1 req/s, retries included

export interface GeocodeOptions {
  countryCodes?: string // e.g. "co"
  limit?: number
  viewbox?: string
  bounded?: boolean
  bias?: { lat: number; lng: number }
}

interface AddressResult extends GeoResult {
  displayName?: string
}

function normalizeText(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function withAtlanticoContext(query: string, bias?: { lat: number; lng: number }): string {
  const q = query.trim().replace(/[,\s]+$/, '')
  const lower = q.toLowerCase()
  if (lower.includes('atlántico') || lower.includes('atlantico') || lower.includes('colombia') || lower.includes('soledad') || lower.includes('barranquilla')) return q
  // Si hay bias (origen establecido), forzar "Soledad, Atlántico" por defecto en lugar de solo "Atlántico" para que Nominatim priorice Soledad frente a Barranquilla.
  if (bias) return `${q}, Soledad, Atlántico, Colombia`
  return `${q}, Atlántico, Colombia`
}

function viewboxAround(lat: number, lng: number): string {
  const v = (n: number) => Number(n.toFixed(6))
  return `${v(lng - BIAS_RADIUS_DEG)},${v(lat + BIAS_RADIUS_DEG)},${v(lng + BIAS_RADIUS_DEG)},${v(lat - BIAS_RADIUS_DEG)}`
}

function explicitLocalityTokens(query: string): string[] {
  const parts = query.split(',').map((p) => p.trim()).filter(Boolean)
  return parts
    .slice(1)
    .map(normalizeText)
    .filter((t) => t && t !== 'atlantico' && t !== 'colombia' && t !== 'co')
}

function matchesLocality(result: AddressResult, tokens: string[]): boolean {
  if (!tokens.length) return true
  const name = normalizeText(result.displayName ?? '')
  return tokens.every((t) => name.includes(t))
}

function dist2(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = a.lat - b.lat
  const dLng = (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180)
  return dLat * dLat + dLng * dLng
}

function pickResult(
  results: AddressResult[],
  bias?: { lat: number; lng: number },
  localityTokens: string[] = []
): AddressResult | null {
  if (!results.length) return null
  // Si el usuario escribió barrio/ciudad, solo aceptar resultados que los mencionen.
  const hasNames = results.some((r) => r.displayName)
  const pool = localityTokens.length && hasNames
    ? results.filter((r) => matchesLocality(r, localityTokens))
    : results
  if (!pool.length) return null
  if (!bias) return pool[0]
  return pool.reduce((best, r) => (dist2(r, bias) < dist2(best, bias) ? r : best), pool[0])
}

export async function geocodeAddress(
  query: string,
  opts: GeocodeOptions = {}
): Promise<AddressResult[]> {
  const { countryCodes = 'co', limit = 5, viewbox, bounded = true, bias } = opts
  const url = new URL(BASE)
  url.searchParams.set('q', query)
  url.searchParams.set('format', 'jsonv2')
  url.searchParams.set('addressdetails', '1')
  url.searchParams.set('limit', String(limit))
  if (countryCodes) url.searchParams.set('countrycodes', countryCodes)
  const effectiveViewbox = viewbox ?? (bias ? viewboxAround(bias.lat, bias.lng) : DEFAULT_VIEWBOX)
  if (effectiveViewbox) {
    url.searchParams.set('viewbox', effectiveViewbox)
    if (bounded) url.searchParams.set('bounded', '1')
  }

  const res = await fetch(url.toString(), {
    headers: { Accept: 'application/json', 'Accept-Language': 'es' }
  })
  if (!res.ok) throw new Error(`Geocoding falló (${res.status})`)
  const data = (await res.json()) as Array<{ lat: string; lon: string; display_name?: string }>
  return data.map((d) => ({
    lat: parseFloat(d.lat),
    lng: parseFloat(d.lon),
    displayName: d.display_name
  }))
}

export async function geocodeOne(query: string, opts?: GeocodeOptions): Promise<GeoResult | null> {
  const bias = opts?.bias
  const cacheKey = bias ? `${query}|bias:${bias.lat.toFixed(4)},${bias.lng.toFixed(4)}` : query
  const cached = geoCache.get(cacheKey)
  if (cached) return cached

  const q = withAtlanticoContext(query, bias)
  const locality = explicitLocalityTokens(query)
  // Sin ciudad/barrio explícitos y con origen: acotar al área del origen para no terminar en otro municipio.
  const firstBounded = resolveBounded(opts?.bounded)
  const limit = opts?.limit ?? (bias ? 5 : 1)
  const results = await geocodeAddress(q, { ...opts, limit, bounded: firstBounded })
  const picked = pickResult(results, bias, locality)
  let found: GeoResult | null = picked ? { lat: picked.lat, lng: picked.lng } : null

  // shortcut: OSM rarely indexes house numbers here; retry WITHOUT the house number and flag the pin as approximate.
  const parts = query.split(',').map((p) => p.trim()).filter(Boolean)
  if (!found && query.includes('#') && (parts.length > 1 || !!bias)) {
    const street = parts[0].replace(/\s+#.*$/, '').trim()
    const tail = parts.length > 1 ? parts.slice(-2) : []
    const rawSimplified = [street, ...tail].filter(Boolean).join(', ').trim()
    const simplified = withAtlanticoContext(rawSimplified, bias)
    if (simplified && simplified !== q) {
      await new Promise((res) => setTimeout(res, GEO_DELAY_MS))
      const simplifiedLocality = explicitLocalityTokens(rawSimplified)
      const fallbackBounded = resolveBounded(opts?.bounded)
      const fallback = await geocodeAddress(simplified, { ...opts, limit, bounded: fallbackBounded })
      const fallbackPicked = pickResult(fallback, bias, simplifiedLocality)
      if (fallbackPicked) found = { lat: fallbackPicked.lat, lng: fallbackPicked.lng, approximate: true }
    }
  }
  if (found) geoCache.set(cacheKey, found)
  return found
}

function resolveBounded(
  requested: boolean | undefined
): boolean {
  if (requested !== undefined) return requested
  return false
}

export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  const url = new URL('https://nominatim.openstreetmap.org/reverse')
  url.searchParams.set('lat', String(lat))
  url.searchParams.set('lon', String(lng))
  url.searchParams.set('format', 'jsonv2')
  const res = await fetch(url.toString(), { headers: { Accept: 'application/json', 'Accept-Language': 'es' } })
  if (!res.ok) return null
  const data = (await res.json()) as { display_name?: string }
  return data.display_name ?? null
}
