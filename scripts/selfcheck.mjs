// Self-check sin framework: usa esbuild (ya viene con Vite) y node:assert.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const mem = new Map()
globalThis.localStorage = {
  getItem: (k) => mem.get(k) ?? null,
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear()
}

const json = (data, status = 200) => ({ ok: status < 300, status, json: async () => data })
let calls = []
let osrmStatus = 200
globalThis.fetch = async (url) => {
  const u = new URL(String(url))
  calls.push(u)
  if (u.host.includes('nominatim')) {
    const q = u.searchParams.get('q')
    if (q === 'Calle 63, Soledad, Atlántico') return json([{ lat: '10.9025501', lon: '-74.8004690' }])
    return json([])
  }
  if (u.host.includes('project-osrm')) {
    if (osrmStatus !== 200) return json({}, osrmStatus)
    // waypoints[i] = posición del coordinate i dentro del viaje optimizado.
    return json({
      code: 'Ok',
      waypoints: [0, 2, 1].map((waypoint_index) => ({ waypoint_index })),
      trips: [{ distance: 22200, duration: 1800 }]
    })
  }
  throw new Error(`fetch inesperado: ${u.href}`)
}

const dir = mkdtempSync(join(tmpdir(), 'misrutas-selfcheck-'))
await build({
  entryPoints: ['src/services/geocoding.ts', 'src/services/routeOptimizer.ts', 'src/services/share.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outdir: dir,
  logLevel: 'silent'
})
const { geocodeOne } = await import(pathToFileURL(join(dir, 'geocoding.js')).href)
const { optimizeRoute } = await import(pathToFileURL(join(dir, 'routeOptimizer.js')).href)
const { buildRouteShareText } = await import(pathToFileURL(join(dir, 'share.js')).href)

const exact = 'Calle 63 #24-10, Ciudadela Metropolitana, Soledad, Atlántico'
calls = []
const first = await geocodeOne(exact)
assert.equal(first?.lat, 10.9025501)
assert.equal(first?.approximate, true)
assert.equal(calls.length, 2)
assert.equal(new URL(calls[1]).searchParams.get('q'), 'Calle 63, Soledad, Atlántico')
console.log('OK fallback con #')

calls = []
assert.equal((await geocodeOne(exact))?.lat, first.lat)
assert.equal(calls.length, 0)
console.log('OK caché sin peticiones')

calls = []
assert.equal(await geocodeOne('Calle 63 #24'), null)
assert.equal(calls.length, 1)
console.log('OK # sin coma no hace fallback')

const stops = [
  { id: 's1', address: 'A', note: '', status: 'pending', lat: 0.5, lng: 0 },
  { id: 's2', address: 'B', note: '', status: 'pending', lat: 0, lng: 1 },
  { id: 's3', address: 'C', note: '', status: 'pending' }
]
const origin = { lat: 0, lng: 0 }

calls = []
const osrm = await optimizeRoute({ origin, stops, roundTrip: false })
assert.deepEqual(osrm.orderedStops.map((s) => s.id), ['s2', 's1', 's3'])
assert.equal(osrm.totalDistanceKm, 22.2)
assert.ok(!('geometry' in osrm))
console.log('OK orden OSRM por waypoint_index')

osrmStatus = 500
const local = await optimizeRoute({ origin, stops, roundTrip: false })
assert.deepEqual(local.orderedStops.map((s) => s.id), ['s1', 's2', 's3'])
assert.ok(local.totalDistanceKm > 0)
console.log('OK fallback local')

const shareText = buildRouteShareText({
  name: 'Ruta Lunes',
  originLabel: 'Calle 72 #43-15, Barranquilla',
  stops: [
    { id: '1', address: 'Calle 30 #18-45, Soledad', note: 'Cliente A', status: 'pending', lat: 10.9, lng: -74.8 },
    { id: '2', address: 'Cra 46 #84-20, Barranquilla', note: '', status: 'done' }
  ]
})
assert.ok(shareText.includes('MisRutas: Ruta Lunes'))
assert.ok(shareText.includes('Origen: Calle 72 #43-15, Barranquilla'))
assert.ok(shareText.includes('1. [ ] Calle 30 #18-45, Soledad (Cliente A)'))
assert.ok(shareText.includes('2. [x] Cra 46 #84-20, Barranquilla'))
assert.ok(shareText.includes('https://waze.com/ul?ll=10.9,-74.8&navigate=yes'))
assert.ok(shareText.includes('https://waze.com/ul?q=Cra%2046%20%2384-20%2C%20Barranquilla&navigate=yes'))
console.log('OK share text')

console.log('TODO PASS')
