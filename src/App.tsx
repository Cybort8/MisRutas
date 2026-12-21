import { useMemo, useState } from 'react'
import { useRoute, type Tab } from './hooks/useRoute'
import { StopCard } from './components/StopCard'
import { MapView } from './components/MapView'
import { SavedRoutes } from './components/SavedRoutes'
import { formatKm, formatMin } from './services/routeOptimizer'
import { openWaze } from './services/navigation'
import { buildRouteShareText } from './services/share'

export default function App() {
  const r = useRoute()
  const [address, setAddress] = useState('')
  const [note, setNote] = useState('')
  const [bulk, setBulk] = useState('')
  const [showBulk, setShowBulk] = useState(false)
  const originPoint = useMemo(() => {
    if (r.current.originLat != null && r.current.originLng != null) {
      return { lat: r.current.originLat, lng: r.current.originLng, label: r.current.originLabel || 'Origen' }
    }
    return undefined
  }, [r.current.originLat, r.current.originLng, r.current.originLabel])

  const addOne = () => {
    r.addStop(address, note)
    setAddress('')
    setNote('')
  }

  const addBulk = () => {
    const lines = bulk.split('\n').map((l) => l.trim()).filter(Boolean)
    if (lines.length === 0) return
    r.addStopsBulk(lines)
    setBulk('')
    setShowBulk(false)
  }

  const save = () => {
    r.saveCurrent(r.current.name)
  }

  const shareRoute = async () => {
    const text = buildRouteShareText(r.current)
    try {
      if (navigator.share) {
        await navigator.share({ title: r.current.name || 'MisRutas', text })
        return
      }
    } catch {
      // usuario canceló o share no disponible: seguimos al fallback de copiar
    }
    try {
      await navigator.clipboard.writeText(text)
      r.setMessage('Ruta copiada al portapapeles.')
    } catch {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer')
    }
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: 'list', label: 'Lista' },
    { id: 'map', label: 'Mapa' },
    { id: 'saved', label: 'Guardadas' }
  ]

  return (
    <div className="min-h-full bg-drac-bg text-drac-fg">
      <header className="sticky top-0 z-20 border-b border-drac-line bg-drac-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div>
            <div className="text-lg font-extrabold tracking-tight text-drac-green">MisRutas</div>
            <div className="text-xs text-drac-muted">Rutas del Atlántico, Colombia · Navega con Waze</div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => r.setDark(!r.dark)}
              className="rounded-xl border border-drac-line px-3 py-2 text-sm"
              aria-label={r.dark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              title="Cambiar tema"
            >
              {r.dark ? '☀️' : '🌙'}
            </button>
            <button onClick={r.newRoute} className="rounded-xl border border-drac-line px-3 py-2 text-sm text-drac-fg hover:bg-drac-surface2">
              Nueva
            </button>
          </div>
        </div>

        <div className="mx-auto flex max-w-3xl gap-2 px-4 pb-3">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => r.setTab(t.id)}
              className={`flex-1 rounded-xl px-3 py-2 text-sm font-semibold ${r.tab === t.id ? 'bg-drac-green text-drac-bg' : 'bg-drac-surface text-drac-muted border border-drac-line'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-4 safe-bottom">
        {r.message && (
          <div className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-drac-line bg-drac-surface px-3 py-2 text-sm text-drac-fg">
            <span>{r.message}</span>
            <button onClick={() => r.setMessage(null)} className="shrink-0 text-drac-muted">✕</button>
          </div>
        )}

        {r.tab === 'list' && (
          <div className="space-y-4">
            {/* Route name */}
            <section className="rounded-2xl border border-drac-line bg-drac-surface p-4">
              <h2 className="mb-2 text-sm font-semibold text-drac-muted">Nombre de la ruta</h2>
              <div className="flex gap-2">
                <input
                  className="w-full rounded-xl border border-drac-line bg-drac-bg px-3 py-3 text-sm outline-none focus:border-drac-purple"
                  placeholder="Ej. Reparto Soledad lunes"
                  value={r.current.name}
                  onChange={(e) => r.setName(e.target.value)}
                />
                <button onClick={save} className="shrink-0 rounded-xl border border-drac-line px-4 py-3 text-sm font-semibold text-drac-fg hover:bg-drac-surface2">
                  Guardar
                </button>
              </div>
              <button onClick={() => { void shareRoute() }} className="mt-2 w-full rounded-xl bg-drac-surface2 px-4 py-3 text-sm font-semibold text-drac-fg hover:bg-drac-surface2">
                Compartir ruta (WhatsApp / copiar)
              </button>
            </section>

            {/* Origin */}
            <section className="rounded-2xl border border-drac-line bg-drac-surface p-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-drac-muted">Punto de partida</h2>
                <div className="flex gap-2">
                  <button onClick={() => { void r.geocodeOrigin() }} disabled={r.geocoding} className="rounded-lg bg-drac-surface2 px-3 py-2 text-xs font-medium text-drac-fg hover:bg-drac-comment/40 disabled:opacity-50">
                    Geocodificar
                  </button>
                  <button onClick={r.useMyLocation} className="rounded-lg bg-drac-surface2 px-3 py-2 text-xs font-medium text-drac-cyan hover:bg-drac-comment/40">
                    📍 Mi ubicación
                  </button>
                </div>
              </div>
              <input
                className="w-full rounded-xl border border-drac-line bg-drac-bg px-3 py-3 text-sm outline-none focus:border-drac-purple"
                placeholder="Origen (ej. Calle 72 #43-15, Barranquilla)"
                value={r.current.originLabel}
                onChange={(e) => r.setOrigin(e.target.value)}
              />
              {originPoint && <p className="mt-2 text-xs text-drac-green">Origen listo: {originPoint.lat.toFixed(5)}, {originPoint.lng.toFixed(5)}</p>}
            </section>

            {/* Add stop */}
            <section className="rounded-2xl border border-drac-line bg-drac-surface p-4">
              <h2 className="mb-2 text-sm font-semibold text-drac-muted">Agregar parada</h2>
              <input
                className="w-full rounded-xl border border-drac-line bg-drac-bg px-3 py-3 text-sm outline-none focus:border-drac-purple"
                placeholder="Dirección (ej. Cra 51B #84-210, Barranquilla)"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') addOne() }}
              />
              <input
                className="mt-2 w-full rounded-xl border border-drac-line bg-drac-bg px-3 py-3 text-sm outline-none focus:border-drac-purple"
                placeholder="Nota / alias (opcional)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') addOne() }}
              />
              <div className="mt-3 flex gap-2">
                <button onClick={addOne} className="flex-1 rounded-xl bg-drac-green px-4 py-3 text-sm font-bold text-drac-bg active:scale-[0.99]">
                  + Agregar
                </button>
                <button onClick={() => setShowBulk((v) => !v)} className="rounded-xl border border-drac-line px-4 py-3 text-sm text-drac-fg">
                  Pegar varias
                </button>
              </div>

              {showBulk && (
                <div className="mt-3">
                  <textarea
                    className="h-32 w-full rounded-xl border border-drac-line bg-drac-bg px-3 py-3 text-sm outline-none focus:border-drac-purple"
                    placeholder={"Una dirección por línea\nCalle 30 #18-45, Soledad\nCra 46 #76-20, Barranquilla\nCalle 38 #5-30, Soledad"}
                    value={bulk}
                    onChange={(e) => setBulk(e.target.value)}
                  />
                  <button onClick={addBulk} className="mt-2 w-full rounded-xl bg-drac-surface2 px-4 py-3 text-sm font-semibold text-drac-fg hover:bg-drac-surface2">
                    Agregar lista
                  </button>
                </div>
              )}
            </section>

            {/* Actions / progress */}
            <section className="rounded-2xl border border-drac-line bg-drac-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm text-drac-muted">
                    Progreso: <span className="font-semibold text-drac-green">{r.progress.done} / {r.progress.total}</span> completadas
                  </div>
                  {r.optInfo && (
                    <div className="mt-1 text-xs text-drac-muted">
                      Estimado: {formatKm(r.optInfo.km)} · {formatMin(r.optInfo.min)} {r.roundTrip ? '(ida y vuelta)' : '(solo ida)'}
                    </div>
                  )}
                </div>
                <label className="flex items-center gap-2 text-sm text-drac-muted">
                  <input type="checkbox" checked={r.roundTrip} onChange={(e) => r.setRoundTrip(e.target.checked)} className="h-4 w-4 accent-drac-green" />
                  Ida y vuelta
                </label>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  onClick={() => { void r.optimize() }}
                  disabled={r.optimizing}
                  className="rounded-xl bg-drac-green px-4 py-3 text-sm font-bold text-drac-bg disabled:opacity-50"
                >
                  {r.optimizing ? 'Optimizando...' : '⚡ Optimizar ruta'}
                </button>
                <button
                  onClick={() => { void r.geocodeAllPending() }}
                  disabled={r.geocoding}
                  className="rounded-xl border border-drac-line px-4 py-3 text-sm font-semibold text-drac-fg hover:bg-drac-surface2 disabled:opacity-50"
                >
                  {r.geocoding ? 'Geocodificando...' : 'Geocodificar faltantes'}
                </button>
              </div>

              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                <button onClick={() => { if (r.progress.done > 0) r.markAllPending() }} className="rounded-lg border border-drac-line px-3 py-2 text-drac-muted hover:bg-drac-surface2">
                  Marcar todas pendientes
                </button>
                <button onClick={() => { if (r.progress.done > 0 && confirm('¿Quitar las paradas completadas?')) r.clearCompleted() }} className="rounded-lg border border-drac-line px-3 py-2 text-drac-muted hover:bg-drac-surface2">
                  Quitar completadas
                </button>
                <button onClick={() => { if (r.progress.total > 0 && confirm('¿Borrar todas las paradas de la ruta actual?')) r.clearAllStops() }} className="rounded-lg border border-drac-red/40 px-3 py-2 text-drac-red hover:bg-drac-red/10">
                  Borrar todo
                </button>
              </div>

              {r.nextPending && (
                <button
                  onClick={() => openWaze({ lat: r.nextPending!.lat, lng: r.nextPending!.lng, address: r.nextPending!.address })}
                  className="mt-2 w-full rounded-xl bg-drac-cyan px-4 py-3 text-sm font-bold text-drac-bg"
                >
                  ▶ Ir a la siguiente: {r.nextPending.address.slice(0, 42)}{r.nextPending.address.length > 42 ? '…' : ''}
                </button>
              )}
            </section>

            {/* Stops list */}
            <section className="space-y-3">
              {r.current.stops.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-drac-comment p-8 text-center text-drac-muted">
                  Aún no hay paradas. Agrega direcciones arriba.
                </div>
              ) : (
                r.current.stops.map((stop, i) => (
                  <StopCard
                    key={stop.id}
                    index={i}
                    stop={stop}
                    isNext={r.nextPending?.id === stop.id}
                    onToggleDone={() => r.toggleDone(stop.id)}
                    onRemove={() => r.removeStop(stop.id)}
                    onMoveUp={() => r.moveStop(stop.id, -1)}
                    onMoveDown={() => r.moveStop(stop.id, 1)}
                    onChange={(patch) => r.updateStop(stop.id, patch)}
                    onGeocode={() => { void r.geocodeStop(stop.id) }}
                    geocoding={r.geocoding}
                  />
                ))
              )}
            </section>

          </div>
        )}

        {r.tab === 'map' && (
          <div className="space-y-3">
            <div className="h-[65vh] min-h-[380px]">
              <MapView stops={r.current.stops} origin={originPoint} nextId={r.nextPending?.id ?? null} onMoveStop={r.setStopCoords} />
            </div>
            <p className="text-xs text-drac-muted">
              Consejo: toca un pin para abrir la parada y navegar con Waze; arrastra un pin para corregir su ubicación. Si una dirección no aparece, geocodifícala desde la Lista.
            </p>
          </div>
        )}

        {r.tab === 'saved' && (
          <SavedRoutes
            routes={r.store.saved}
            onLoad={r.loadSaved}
            onDuplicate={r.duplicateSaved}
            onDelete={r.deleteSaved}
          />
        )}
      </main>

      <footer className="mx-auto max-w-3xl px-4 pb-8 pt-2 text-center text-xs text-drac-comment">
        MisRutas · Datos de mapa © OpenStreetMap · Ruteo OSRM · Geocoding Nominatim
      </footer>
    </div>
  )
}
