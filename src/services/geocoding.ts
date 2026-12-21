import type { GeoResult } from '../types'
import { geoCache } from './storage'

// Nominatim public endpoint (OSM). Usage policy: max ~1 req/s, identify the app via User-Agent/Referer.
const BASE = 'https://nominatim.openstreetmap.org/search'

// Departamento del Atlántico (Colombia). left,top,right,bottom (lon/lat)
const DEFAULT_VIEWBOX = '-75.35,11.05,-74.62,10.25'

export const GEO_DELAY_MS = 1100 // Nominatim fair use: max ~1 req/s, retries included

export interface GeocodeOptions {
  countryCodes?: string // e.g. "co"
  limit?: number
  viewbox?: string
  bounded?: boolean
}

function withAtlanticoContext(query: string): string {
  const q = query.trim()
  const lower = q.toLowerCase()
  if (lower.includes('atlántico') || lower.includes('atlantico') || lower.includes('colombia')) return q
  return `${q}, Atlántico, Colombia`
}

export async function geocodeAddress(
  query: string,
  opts: GeocodeOptions = {}
): Promise<GeoResult[]> {
  const { countryCodes = 'co', limit = 5, viewbox = DEFAULT_VIEWBOX, bounded = true } = opts
  const url = new URL(BASE)
  url.searchParams.set('q', query)
  url.searchParams.set('format', 'jsonv2')
  url.searchParams.set('addressdetails', '1')
  url.searchParams.set('limit', String(limit))
  if (countryCodes) url.searchParams.set('countrycodes', countryCodes)
  if (viewbox) {
    url.searchParams.set('viewbox', viewbox)
    if (bounded) url.searchParams.set('bounded', '1')
  }

  const res = await fetch(url.toString(), {
    headers: { Accept: 'application/json', 'Accept-Language': 'es' }
  })
  if (!res.ok) throw new Error(`Geocoding falló (${res.status})`)
  const data = (await res.json()) as Array<{ lat: string; lon: string; display_name: string }>
  return data.map((d) => ({ lat: parseFloat(d.lat), lng: parseFloat(d.lon) }))
}

export async function geocodeOne(query: string, opts?: GeocodeOptions): Promise<GeoResult | null> {
  const cached = geoCache.get(query)
  if (cached) return cached
  const q = withAtlanticoContext(query)
  const results = await geocodeAddress(q, { ...opts, limit: 1 })
  let found = results[0] ?? null
  // shortcut: OSM rarely indexes house numbers here; retry as "calle, municipio" and flag the pin as approximate.
  const parts = query.split(',').map((p) => p.trim()).filter(Boolean)
  if (!found && parts.length > 1 && query.includes('#')) {
    const street = parts[0].replace(/\s+#.*$/, '')
    const tail = parts.slice(-2)
    const simplified = withAtlanticoContext([street, ...tail].join(', ').trim())
    if (simplified && simplified !== q) {
      await new Promise((res) => setTimeout(res, GEO_DELAY_MS))
      const fallback = await geocodeAddress(simplified, { ...opts, limit: 1 })
      if (fallback[0]) found = { ...fallback[0], approximate: true }
    }
  }
  if (found) geoCache.set(query, found)
  return found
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
