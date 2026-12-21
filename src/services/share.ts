import type { RouteState } from '../types'
import { wazeUrl } from './navigation'

export function buildRouteShareText(route: RouteState): string {
  const lines: string[] = []
  lines.push(`MisRutas: ${route.name || 'Mi ruta'}`)
  if (route.originLabel.trim()) lines.push(`Origen: ${route.originLabel.trim()}`)
  lines.push('')
  if (route.stops.length === 0) {
    lines.push('(Sin paradas)')
  } else {
    route.stops.forEach((s, i) => {
      const mark = s.status === 'done' ? '[x]' : '[ ]'
      const note = s.note.trim() ? ` (${s.note.trim()})` : ''
      lines.push(`${i + 1}. ${mark} ${s.address}${note}`)
      lines.push(`   Waze: ${wazeUrl({ lat: s.lat, lng: s.lng, address: s.address })}`)
    })
  }
  return lines.join('\n')
}
