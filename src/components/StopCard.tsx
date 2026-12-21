import type { Stop } from '../types'
import { openWaze, googleMapsUrl } from '../services/navigation'

interface Props {
  index: number
  stop: Stop
  isNext: boolean
  onToggleDone: () => void
  onRemove: () => void
  onMoveUp: () => void
  onMoveDown: () => void
  onChange: (patch: Partial<Stop>) => void
  onGeocode: () => void
  geocoding?: boolean
}

export function StopCard({ index, stop, isNext, onToggleDone, onRemove, onMoveUp, onMoveDown, onChange, onGeocode, geocoding }: Props) {
  const done = stop.status === 'done'
  return (
    <div className={`rounded-2xl border p-3 transition ${done ? 'border-slate-800 bg-slate-900/40 opacity-70' : isNext ? 'border-emerald-500 bg-emerald-950/30 ring-1 ring-emerald-500' : 'border-slate-800 bg-slate-900'}`}>
      <div className="flex items-start gap-3">
        <button
          onClick={onToggleDone}
          className={`mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-bold ${done ? 'border-emerald-500 bg-emerald-500 text-slate-950' : 'border-slate-600 text-slate-300'}`}
          aria-label={done ? 'Marcar pendiente' : 'Marcar completada'}
          title={done ? 'Marcar pendiente' : 'Marcar completada'}
        >
          {done ? '✓' : index + 1}
        </button>

        <div className="min-w-0 flex-1">
          <input
            className={`w-full bg-transparent text-base font-medium outline-none placeholder:text-slate-500 ${done ? 'line-through text-slate-400' : 'text-slate-100'}`}
            value={stop.address}
            onChange={(e) => onChange({ address: e.target.value })}
            placeholder="Dirección"
          />
          <input
            className="mt-1 w-full bg-transparent text-sm text-slate-400 outline-none placeholder:text-slate-600"
            value={stop.note}
            onChange={(e) => onChange({ note: e.target.value })}
            placeholder="Nota (ej. Cliente A - factura)"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            {stop.lat != null && stop.lng != null ? (
              <>
                <span className="rounded-full bg-slate-800 px-2 py-1 text-emerald-400">📍 {stop.lat.toFixed(4)}, {stop.lng.toFixed(4)}</span>
                {stop.approximate && (
                  <span className="rounded-full bg-amber-900/50 px-2 py-1 text-amber-300" title="Aproximado: arrastra el pin en el mapa para corregirlo">aproximado</span>
                )}
              </>
            ) : (
              <button onClick={onGeocode} disabled={geocoding} className="rounded-full bg-amber-900/50 px-2 py-1 text-amber-300 hover:bg-amber-900 disabled:opacity-50">
                {geocoding ? 'Geocodificando...' : '⚠ Sin coordenadas · Geocodificar'}
              </button>
            )}
            {isNext && !done && <span className="rounded-full bg-emerald-600/30 px-2 py-1 text-emerald-300">Siguiente</span>}
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          onClick={() => openWaze({ lat: stop.lat, lng: stop.lng, address: stop.address })}
          className="flex-1 rounded-xl bg-cyan-500 px-3 py-3 text-sm font-bold text-slate-950 active:scale-[0.99]"
        >
          Ir con Waze
        </button>
        <a
          href={googleMapsUrl({ lat: stop.lat, lng: stop.lng, address: stop.address })}
          target="_blank"
          rel="noreferrer"
          className="rounded-xl border border-slate-700 px-3 py-3 text-sm text-slate-300 hover:bg-slate-800"
        >
          Maps
        </a>
      </div>

      <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
        <div className="flex gap-1">
          <button onClick={onMoveUp} className="rounded-lg px-2 py-2 hover:bg-slate-800" aria-label="Subir">▲</button>
          <button onClick={onMoveDown} className="rounded-lg px-2 py-2 hover:bg-slate-800" aria-label="Bajar">▼</button>
        </div>
        <button onClick={onRemove} className="rounded-lg px-2 py-2 text-red-400 hover:bg-red-950/40">Eliminar</button>
      </div>
    </div>
  )
}
