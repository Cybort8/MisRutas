import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
  const [geocoding, setGeocoding] = useState(false)
  const geocodingRef = useRef(false)
  const storeRef = useRef(store)
  storeRef.current = store
  const [optInfo, setOptInfo] = useState<{ km: number; min: number } | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => { storage.save(store) }, [store])

  // apply dark class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', store.dark)
  }, [store.dark])

  const current = store.current
  const setCurrent = useCallback((updater: (r: RouteState) => RouteState) => {
    setOptInfo(null)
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
    setCurrent((r) => ({
      ...r,
      stops: r.stops.map((s) => {
        if (s.id !== id) return s
        // Una dirección editada necesita coordenadas nuevas; el pin viejo corresponde al texto anterior.
        const changed = patch.address !== undefined && patch.address !== s.address
        return changed
          ? { ...s, ...patch, lat: undefined, lng: undefined, approximate: undefined }
          : { ...s, ...patch }
      })
    }))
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

  const markAllPending = useCallback(() => {
    setCurrent((r) => ({ ...r, stops: r.stops.map((s) => s.status === 'done' ? { ...s, status: 'pending' } : s) }))
  }, [setCurrent])

  const clearCompleted = useCallback(() => {
    setCurrent((r) => ({ ...r, stops: r.stops.filter((s) => s.status !== 'done') }))
  }, [setCurrent])

  const clearAllStops = useCallback(() => {
    setCurrent((r) => ({ ...r, stops: [] }))
  }, [setCurrent])

  const setOrigin = useCallback((label: string, lat?: number, lng?: number) => {
    setCurrent((r) => ({ ...r, originLabel: label, originLat: lat, originLng: lng }))
  }, [setCurrent])

  const runGeocodeOrigin = useCallback(async () => {
    const label = current.originLabel.trim()
    if (!label) { setMessage('Escribe una dirección de origen primero.'); return null }
    setMessage('Geocodificando origen...')
    try {
      const r = await geocodeOne(label)
      if (!r) { setMessage(`No se encontró el origen: "${label}".`); return null }
      setOrigin(label, r.lat, r.lng)
      setMessage(r.approximate ? 'Origen geocodificado (ubicación aproximada).' : 'Origen geocodificado.')
      return r
    } catch (e) {
      setMessage(`Error geocodificando origen: ${(e as Error).message}`)
      return null
    }
  }, [current.originLabel, setOrigin])

  const runGeocodeAllPending = useCallback(async (): Promise<Record<string, { lat: number; lng: number; approximate?: boolean }>> => {
    const pending = storeRef.current.current.stops.filter((s) => s.lat == null || s.lng == null)
    if (pending.length === 0) { setMessage('Todas las paradas ya tienen coordenadas.'); return {} }
    setMessage(`Geocodificando ${pending.length} parada(s)...`)
    let failed = 0
    const found: Record<string, { lat: number; lng: number; approximate?: boolean }> = {}
    for (let i = 0; i < pending.length; i++) {
      const s = pending[i]
      setMessage(`Geocodificando ${i + 1}/${pending.length}...`)
      const r = await geocodeOne(s.address).catch(() => null)
      if (r) {
        found[s.id] = { lat: r.lat, lng: r.lng, approximate: r.approximate ?? false }
        updateStop(s.id, { lat: r.lat, lng: r.lng, approximate: r.approximate ?? false })
      } else {
        failed++
      }
      // Nominatim policy: 1 req/sec
      if (i < pending.length - 1) await new Promise((res) => setTimeout(res, GEO_DELAY_MS))
    }
    setMessage(failed ? `Listo. ${failed} dirección(es) no se encontraron.` : 'Todas las direcciones geocodificadas.')
    return found
  }, [updateStop])

  const geocodeOrigin = useCallback(async () => {
    if (geocodingRef.current) return null
    geocodingRef.current = true
    setGeocoding(true)
    try { return await runGeocodeOrigin() }
    finally { geocodingRef.current = false; setGeocoding(false) }
  }, [runGeocodeOrigin])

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
    if (geocodingRef.current) return null
    const stop = storeRef.current.current.stops.find((s) => s.id === id)
    if (!stop) return
    geocodingRef.current = true
    setGeocoding(true)
    try {
      const r = await geocodeOne(stop.address)
      if (!r) { setMessage(`No se encontró: "${stop.address}". Ajusta la dirección.`); return null }
      updateStop(id, { lat: r.lat, lng: r.lng, address: stop.address, approximate: r.approximate ?? false })
      return r
    } catch (e) {
      setMessage(`Error geocodificando "${stop.address}": ${(e as Error).message}`)
      return null
    } finally {
      geocodingRef.current = false
      setGeocoding(false)
    }
  }, [updateStop])

  const geocodeAllPending = useCallback(async (): Promise<boolean> => {
    if (geocodingRef.current) return false
    geocodingRef.current = true
    setGeocoding(true)
    try {
      const pending = storeRef.current.current.stops.filter((s) => s.lat == null || s.lng == null)
      const found = await runGeocodeAllPending()
      const failed = pending.filter((s) => !found[s.id]).length
      return failed === 0
    } finally { geocodingRef.current = false; setGeocoding(false) }
  }, [runGeocodeAllPending])

  const optimize = useCallback(async () => {
    const cur = storeRef.current.current
    if (cur.stops.length < 2) { setMessage('Agrega al menos 2 paradas para optimizar.'); return }
    if (geocodingRef.current) return
    const missing = cur.stops.filter((s) => s.lat == null || s.lng == null).length
    const originMissingCoords = cur.originLabel.trim() !== '' && (cur.originLat == null || cur.originLng == null)
    let origin = cur.originLat != null && cur.originLng != null ? { lat: cur.originLat, lng: cur.originLng } : undefined
    let stopsForOptimize = cur.stops
    if (missing > 0 || originMissingCoords) {
      const parts: string[] = []
      if (originMissingCoords) parts.push('el origen')
      if (missing > 0) parts.push(`${missing} parada(s)`)
      const ok = confirm(`Falta geocodificar ${parts.join(' y ')}. ¿Geocodificar antes de optimizar? (Nominatim: ~1s por dirección)`)
      if (ok) {
        geocodingRef.current = true
        setGeocoding(true)
        try {
          if (originMissingCoords) {
            const o = await runGeocodeOrigin()
            if (!o) return
            origin = { lat: o.lat, lng: o.lng }
          }
          if (missing > 0) {
            const found = await runGeocodeAllPending()
            stopsForOptimize = cur.stops.map((s) => found[s.id] ? { ...s, ...found[s.id] } : s)
          }
        } finally {
          geocodingRef.current = false
          setGeocoding(false)
        }
      }
    }
    setOptimizing(true)
    setMessage('Optimizando ruta...')
    try {
      const latest = storeRef.current.current
      const result = await optimizeRoute({ origin, stops: stopsForOptimize, roundTrip: latest.roundTrip })
      setCurrent((r) => ({ ...r, stops: result.orderedStops }))
      setOptInfo({ km: result.totalDistanceKm, min: result.totalDurationMin })
      const stillMissing = stopsForOptimize.filter((s) => s.lat == null || s.lng == null).length
      setMessage(stillMissing ? `Ruta optimizada. ${stillMissing} parada(s) sin coordenadas al final.` : 'Ruta optimizada.')
      return result
    } finally {
      setOptimizing(false)
    }
  }, [setCurrent, runGeocodeOrigin, runGeocodeAllPending])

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

  const setName = useCallback((name: string) => {
    setCurrent((r) => ({ ...r, name }))
  }, [setCurrent])

  const loadSaved = useCallback((id: string) => {
    const found = store.saved.find((r) => r.id === id)
    if (!found) return
    const hasWork = current.stops.length > 0 || current.originLabel.trim() !== '' || current.name.trim() !== 'Mi ruta'
    if (hasWork && !confirm('Esto reemplazará la ruta actual. ¿Continuar?')) return
    setStore((s) => ({ ...s, current: { ...found, id: 'current', updatedAt: Date.now() } }))
    setTab('list')
    setMessage('Ruta cargada.')
  }, [store.saved, current.stops.length, current.originLabel, current.name])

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
    const hasWork = current.stops.length > 0 || current.originLabel.trim() !== '' || current.name.trim() !== 'Mi ruta'
    if (hasWork && !confirm('Esto reemplazará la ruta actual. ¿Continuar?')) return
    setStore((s) => ({ ...s, current: storage.emptyRoute() }))
    setOptInfo(null)
    setMessage(null)
    setTab('list')
  }, [current.stops.length, current.originLabel, current.name])

  const progress = useMemo(() => {
    const total = current.stops.length
    const done = current.stops.filter((s) => s.status === 'done').length
    return { done, total }
  }, [current.stops])

  const nextPending = useMemo(() => current.stops.find((s) => s.status === 'pending') ?? null, [current.stops])

  return {
    store, current, tab, setTab, dark: store.dark, setDark,
    addStop, addStopsBulk, updateStop, removeStop, moveStop, toggleDone,
    markAllPending, clearCompleted, clearAllStops,
    setOrigin, geocodeOrigin, useMyLocation, geocodeStop, geocodeAllPending, geocoding, setStopCoords,
    optimize, optimizing, optInfo, roundTrip: current.roundTrip, setRoundTrip,
    name: current.name, setName, saveCurrent, loadSaved, duplicateSaved, deleteSaved, newRoute,
    progress, nextPending, message, setMessage
  }
}
