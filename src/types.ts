export type StopStatus = 'pending' | 'done'

export interface Stop {
  id: string
  address: string
  note: string
  lat?: number
  lng?: number
  approximate?: boolean
  status: StopStatus
}

export interface RouteState {
  id: string
  name: string
  originLabel: string
  originLat?: number
  originLng?: number
  stops: Stop[]
  roundTrip: boolean
  createdAt: number
  updatedAt: number
}

export interface GeoResult {
  lat: number
  lng: number
  approximate?: boolean
}

export interface OptimizeResult {
  orderedStops: Stop[]
  totalDistanceKm: number
  totalDurationMin: number
  geometry: [number, number][] // [lat, lng] polyline
}
