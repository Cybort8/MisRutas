/** Build a Waze deep link. Prefer coordinates for precision. */
export function wazeUrl(opts: { lat?: number; lng?: number; address?: string }): string {
  if (opts.lat != null && opts.lng != null) {
    return `https://waze.com/ul?ll=${opts.lat},${opts.lng}&navigate=yes`
  }
  const q = encodeURIComponent(opts.address ?? '')
  return `https://waze.com/ul?q=${q}&navigate=yes`
}

export function openWaze(opts: { lat?: number; lng?: number; address?: string }): void {
  window.open(wazeUrl(opts), '_blank', 'noopener,noreferrer')
}

/** Google Maps fallback link (handy if user doesn't have Waze). */
export function googleMapsUrl(opts: { lat?: number; lng?: number; address?: string }): string {
  if (opts.lat != null && opts.lng != null) {
    return `https://www.google.com/maps/dir/?api=1&destination=${opts.lat},${opts.lng}&travelmode=driving`
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(opts.address ?? '')}`
}
