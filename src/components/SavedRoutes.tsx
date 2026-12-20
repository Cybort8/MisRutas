import type { RouteState } from '../types'

export function SavedRoutes({ routes, onLoad, onDuplicate, onDelete }: {
  routes: RouteState[]
  onLoad: (id: string) => void
  onDuplicate: (id: string) => void
  onDelete: (id: string) => void
}) {
  if (routes.length === 0) {
    return <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center text-slate-400">No hay rutas guardadas. Desde la pestaña Lista puedes guardar la ruta actual.</div>
  }
  return (
    <div className="space-y-3">
      {routes.map((r) => {
        const done = r.stops.filter((s) => s.status === 'done').length
        return (
          <div key={r.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-base font-semibold text-slate-100">{r.name}</div>
                <div className="mt-1 text-sm text-slate-400">
                  {r.stops.length} paradas · {done} completadas
                  {r.roundTrip ? ' · ida y vuelta' : ' · solo ida'}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {new Date(r.updatedAt).toLocaleString('es-CO')}
                </div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={() => onLoad(r.id)} className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950">Cargar</button>
              <button onClick={() => onDuplicate(r.id)} className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800">Duplicar</button>
              <button onClick={() => { if (confirm(`¿Eliminar "${r.name}"?`)) onDelete(r.id) }} className="rounded-xl border border-red-900/60 px-4 py-2 text-sm text-red-400 hover:bg-red-950/40">Eliminar</button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
