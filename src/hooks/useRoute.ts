import { useCallback, useEffect, useMemo, useState } from 'react'
import type { RouteState, Stop } from '../types'
import { storage } from '../services/storage'
import { uid } from '../utils/id'
import { GEO_DELAY_MS, geocodeOne, reverseGeocode } from '../services/geocoding'
import { optimizeRoute } from '../services/routeOptimizer'

export type Tab = 'list' | 'map' | 'saved'

export function useRoute() {
  const [store, setStore] = useState(() => storage.load())
  const [tab, setTab] = useState<Tab>('list')
  const [optimizing, setOptimizing] = useState(false)
  const [optInfo, setOptInfo] = useState<{ km: number; min: number } | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => { storage.save(store) }, [store])

  // apply dark class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', store.dark)
  }, [store.dark])

  const current = store.current
  const setCurrent = useCallback((updater: (r: RouteState) => RouteState) => {
    setStore((s) => ({ ...s, current: updater({ ...s.current, updatedAt: Date.now() }) }))
  }, [])

  const setDark = (dark: boolean) => setStore((s) => ({ ...s, dark }))

  const addStop = useCallback((address: string, note = '') => {
    const clean = address.trim()
    if (!clean) return
    const stop: Stop = { id: uid(), address: clean, note: note.trim(), status: 'pending' }
    setCurrent((r) => ({ ...r, stops: [...r.stops, stop] }))
  }, [setCurrent])

  const addStopsBulk = useCallback((lines: string[]) => {
    const stops: Stop[] = lines
      .map((l) => l.trim())
      .filter(Boolean)
      .map((address) => ({ id: uid(), address, note: '', status: 'pending' as const }))
    if (stops.length) setCurrent((r) => ({ ...r, stops: [...r.stops, ...stops] }))
  }, [setCurrent])

  const updateStop = useCallback((id: string, patch: Partial<Stop>) => {
    setCurrent((r) => ({ ...r, stops: r.stops.map((s) => (s.id === id ? { ...s, ...patch } : s)) }))
  }, [setCurrent])

  const removeStop = useCallback((id: string) => {
    setCurrent((r) => ({ ...r, stops: r.stops.filter((s) => s.id !== id) }))
  }, [setCurrent])

  const moveStop = useCallback((id: string, dir: -1 | 1) => {
    setCurrent((r) => {
      const idx = r.stops.findIndex((s) => s.id === id)
      if (idx < 0) return r
      const j = idx + dir
      if (j < 0 || j >= r.stops.length) return r
      const next = r.stops.slice()
      const [item] = next.splice(idx, 1)
      next.splice(j, 0, item)
      return { ...r, stops: next }
    })
  }, [setCurrent])

  const toggleDone = useCallback((id: string) => {
    setCurrent((r) => ({
      ...r,
      stops: r.stops.map((s) => (s.id === id ? { ...s, status: s.status === 'done' ? 'pending' : 'done' } : s))
    }))
  }, [setCurrent])

  const setOrigin = useCallback((label: string, lat?: number, lng?: number) => {
    setCurrent((r) => ({ ...r, originLabel: label, originLat: lat, originLng: lng }))
  }, [setCurrent])

  const useMyLocation = useCallback(async () => {
    if (!('geolocation' in navigator)) { setMessage('Tu navegador no soporta geolocalización.'); return }
    setMessage('Obteniendo ubicación...')
    await new Promise<void>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const { latitude, longitude } = pos.coords
          let label = `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
          try { const name = await reverseGeocode(latitude, longitude); if (name) label = name } catch { /* keep coords */ }
          setOrigin(label, latitude, longitude)
          setMessage('Ubicación actual establecida como origen.')
          resolve()
        },
        (err) => { setMessage(`No se pudo obtener la ubicación: ${err.message}`); resolve() },
        { enableHighAccuracy: true, timeout: 10000 }
      )
    })
  }, [setOrigin])

  const setStopCoords = useCallback((id: string, lat: number, lng: number) => {
    updateStop(id, { lat, lng, approximate: false })
  }, [updateStop])

  const geocodeStop = useCallback(async (id: string) => {
    const stop = current.stops.find((s) => s.id === id)
    if (!stop) return
    try {
      const r = await geocodeOne(stop.address)
      if (!r) { setMessage(`No se encontró: "${stop.address}". Ajusta la dirección.`); return null }
      updateStop(id, { lat: r.lat, lng: r.lng, address: stop.address, approximate: r.approximate ?? false })
      return r
    } catch (e) {
      setMessage(`Error geocodificando "${stop.address}": ${(e as Error).message}`)
      return null
    }
  }, [current.stops, updateStop])

  const geocodeAllPending = useCallback(async () => {
    const pending = current.stops.filter((s) => s.lat == null || s.lng == null)
    if (pending.length === 0) return
    setMessage(`Geocodificando ${pending.length} parada(s)...`)
    let failed = 0
    for (const s of pending) {
      const r = await geocodeOne(s.address).catch(() => null)
      if (r) updateStop(s.id, { lat: r.lat, lng: r.lng, approximate: r.approximate ?? false })
      else failed++
      // Nominatim policy: 1 req/sec
      await new Promise((res) => setTimeout(res, GEO_DELAY_MS))
    }
    setMessage(failed ? `Listo. ${failed} dirección(es) no se encontraron.` : 'Todas las direcciones geocodificadas.')
  }, [current.stops, updateStop])

  const optimize = useCallback(async () => {
    if (current.stops.length < 2) { setMessage('Agrega al menos 2 paradas para optimizar.'); return }
    setOptimizing(true)
    setMessage('Optimizando ruta...')
    try {
      // shortcut: optimize only geocoded stops; bulk geocoding is a separate explicit action (Nominatim allows ~1 req/s).
      const origin = current.originLat != null && current.originLng != null ? { lat: current.originLat, lng: current.originLng } : undefined
      const result = await optimizeRoute({ origin, stops: current.stops, roundTrip: current.roundTrip })
      setCurrent((r) => ({ ...r, stops: result.orderedStops }))
      setOptInfo({ km: result.totalDistanceKm, min: result.totalDurationMin })
      const missing = current.stops.filter((s) => s.lat == null || s.lng == null).length
      setMessage(missing ? `Ruta optimizada. ${missing} parada(s) sin coordenadas al final.` : 'Ruta optimizada.')
      return result
    } finally {
      setOptimizing(false)
    }
  }, [current, setCurrent])

  const setRoundTrip = (v: boolean) => setCurrent((r) => ({ ...r, roundTrip: v }))

  const saveCurrent = useCallback((name?: string) => {
    const copy: RouteState = {
      ...current,
      id: uid(),
      name: (name ?? current.name).trim() || 'Ruta guardada',
      createdAt: Date.now(),
      updatedAt: Date.now()
    }
    setStore((s) => ({ ...s, saved: [copy, ...s.saved] }))
    setMessage('Ruta guardada.')
  }, [current])

  const loadSaved = useCallback((id: string) => {
    const found = store.saved.find((r) => r.id === id)
    if (!found) return
    setStore((s) => ({ ...s, current: { ...found, id: 'current', updatedAt: Date.now() } }))
    setTab('list')
    setMessage('Ruta cargada.')
  }, [store.saved])

  const duplicateSaved = useCallback((id: string) => {
    const found = store.saved.find((r) => r.id === id)
    if (!found) return
    const copy = { ...found, id: uid(), name: `${found.name} (copia)`, createdAt: Date.now(), updatedAt: Date.now() }
    setStore((s) => ({ ...s, saved: [copy, ...s.saved] }))
  }, [store.saved])

  const deleteSaved = useCallback((id: string) => {
    setStore((s) => ({ ...s, saved: s.saved.filter((r) => r.id !== id) }))
  }, [])

  const newRoute = useCallback(() => {
    setStore((s) => ({ ...s, current: storage.emptyRoute() }))
    setOptInfo(null)
    setTab('list')
  }, [])

  const progress = useMemo(() => {
    const total = current.stops.length
    const done = current.stops.filter((s) => s.status === 'done').length
    return { done, total }
  }, [current.stops])

  const nextPending = useMemo(() => current.stops.find((s) => s.status === 'pending') ?? null, [current.stops])

  return {
    store, current, tab, setTab, dark: store.dark, setDark,
    addStop, addStopsBulk, updateStop, removeStop, moveStop, toggleDone,
    setOrigin, useMyLocation, geocodeStop, geocodeAllPending, setStopCoords,
    optimize, optimizing, optInfo, roundTrip: current.roundTrip, setRoundTrip,
    name: current.name, saveCurrent, loadSaved, duplicateSaved, deleteSaved, newRoute,
    progress, nextPending, message, setMessage
  }
}
