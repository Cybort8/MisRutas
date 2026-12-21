import { useEffect, useMemo, useState } from 'react'
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Stop } from '../types'
import { openWaze } from '../services/navigation'

// Fix default marker icons in Vite bundling
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png'
import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'

// @ts-expect-error leaflet icon merge
delete L.Icon.Default.prototype._getIconUrl
L.Icon.Default.mergeOptions({ iconRetinaUrl: markerIcon2x, iconUrl: markerIcon, shadowUrl: markerShadow })

const originIcon = new L.DivIcon({
  className: '',
  html: '<div style="background:#50fa7b;color:#282a36;width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:14px;border:2px solid #f8f8f2;box-shadow:0 2px 8px #000a">A</div>',
  iconSize: [30, 30],
  iconAnchor: [15, 15]
})

function numberedIcon(n: number, done: boolean, isNext: boolean) {
  const bg = done ? '#6272a4' : isNext ? '#8be9fd' : '#bd93f9'
  return new L.DivIcon({
    className: '',
    html: `<div style="background:${bg};color:#282a36;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;border:2px solid #f8f8f2;box-shadow:0 2px 6px #0008">${n}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  })
}

function FitBounds({ points }: { points: [number, number][] }) {
  const map = useMap()
  const key = points.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join('|')
  useEffect(() => {
    if (points.length === 0) return
    if (points.length === 1) { map.setView(points[0], 15); return }
    map.fitBounds(L.latLngBounds(points), { padding: [30, 30] })
  }, [map, key]) // reencuadra cuando cambia el conjunto de puntos; el drag no cambia coords hasta soltar
  return null
}

export function MapView({ stops, origin, nextId, onMoveStop }: {
  stops: Stop[]
  origin?: { lat: number; lng: number; label: string }
  nextId: string | null
  onMoveStop?: (id: string, lat: number, lng: number) => void
}) {
  const [useWazeEmbed, setUseWazeEmbed] = useState(false) // toggle Leaflet vs Waze LiveMap embed

  const points = useMemo(() => {
    const p: [number, number][] = []
    if (origin) p.push([origin.lat, origin.lng])
    for (const s of stops) if (s.lat != null && s.lng != null) p.push([s.lat, s.lng])
    return p
  }, [stops, origin])

  const center: [number, number] = points[0] ?? [10.9685, -74.7813] // Barranquilla (Costa Caribe)
  const embedLat = origin?.lat ?? center[0]
  const embedLng = origin?.lng ?? center[1]

  return (
    <div className="flex h-full w-full flex-col gap-2">
      <div className="flex justify-end gap-1">
        <button
          onClick={() => setUseWazeEmbed(false)}
          className={`rounded-lg px-3 py-1 text-xs font-semibold ${!useWazeEmbed ? 'bg-drac-green text-drac-bg' : 'bg-drac-surface text-drac-muted border border-drac-line'}`}
        >
          OSM (Leaflet)
        </button>
        <button
          onClick={() => setUseWazeEmbed(true)}
          className={`rounded-lg px-3 py-1 text-xs font-semibold ${useWazeEmbed ? 'bg-drac-cyan text-drac-bg' : 'bg-drac-surface text-drac-muted border border-drac-line'}`}
        >
          🗺️ Waze LiveMap
        </button>
      </div>
      <div className="relative h-full w-full overflow-hidden rounded-2xl border border-drac-line">
        {useWazeEmbed ? (
          <iframe
            src={`https://embed.waze.com/iframe?zoom=15&lat=${embedLat}&lon=${embedLng}&ct=livemap`}
            width="100%"
            height="100%"
            style={{ border: 0, minHeight: '380px' }}
            allowFullScreen
            title="Waze LiveMap"
          />
        ) : (
          <MapContainer center={center} zoom={12} style={{ height: '100%', width: '100%' }}>
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
        {points.length > 0 && <FitBounds points={points} />}
        {origin && (
          <Marker position={[origin.lat, origin.lng]} icon={originIcon}>
            <Popup>
              <strong>Origen</strong><br />{origin.label}
            </Popup>
          </Marker>
        )}
        {stops.map((s, i) =>
          s.lat != null && s.lng != null ? (
            <Marker
              key={s.id}
              position={[s.lat, s.lng]}
              icon={numberedIcon(i + 1, s.status === 'done', s.id === nextId)}
              draggable={!!onMoveStop}
              eventHandlers={onMoveStop ? {
                dragend: (e) => {
                  const p = (e.target as L.Marker).getLatLng()
                  onMoveStop(s.id, p.lat, p.lng)
                }
              } : undefined}
            >
              <Popup>
                <div className="text-sm">
                  <strong>{i + 1}. {s.address}</strong>
                  {s.note && <><br /><span>{s.note}</span></>}
                  <br />
                  <button
                    style={{ marginTop: 6, background: '#8be9fd', color: '#282a36', padding: '6px 10px', borderRadius: 8, fontWeight: 700, border: 'none' }}
                    onClick={() => openWaze({ lat: s.lat!, lng: s.lng!, address: s.address })}
                  >
                    Ir con Waze
                  </button>
                </div>
              </Popup>
            </Marker>
          ) : null
        )}
        {points.length >= 2 && <Polyline positions={points} pathOptions={{ color: '#bd93f9', weight: 4, opacity: 0.8 }} />}
          </MapContainer>
        )}
      </div>
    </div>
  )
}
