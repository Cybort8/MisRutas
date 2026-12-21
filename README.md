# MisRutas

PWA mobile-first para gestionar direcciones, optimizar rutas y navegar cada parada con Waze.

## Stack
- React + TypeScript + Vite
- Tailwind CSS
- `vite-plugin-pwa` (manifest + service worker, instalable)
- Leaflet + OpenStreetMap (mapa)
- Nominatim (geocodificación) y OSRM (optimización TSP sobre red vial), con fallback local Nearest-Neighbor + 2-opt (Haversine)
- Persistencia local en `localStorage` (sin backend)

## Funciones
- Agregar direcciones manualmente o en bloque (una por línea), con nota/alias.
- Usar ubicación GPS actual como origen, o geocodificar el origen escrito.
- Geocodificar direcciones a coordenadas (prioriza Colombia `countrycodes=co`), con progreso y sin paralelizar (máx. ~1 req/s).
- Optimizar orden de paradas (ida abierta o ida y vuelta); si faltan coordenadas, ofrece geocodificarlas antes.
- Botón **Ir con Waze** por parada (deep link por coordenadas) y compartir la ruta (WhatsApp/copiar).
- Marcar completadas, saltar a la siguiente pendiente y limpiar (marcar pendientes/quitar completadas/borrar todo).
- Guardar/duplicar/cargar rutas con nombre editable y confirmación antes de reemplazar la ruta actual.
- Mapa con pines numerados y línea de ruta (pines arrastrables).
- Modo oscuro.

## Ejecutar en local
```bash
npm install
npm run dev
```
Abrir la URL que muestra Vite (normalmente `http://localhost:5173`).

## Build
```bash
npm run build
npm run preview
```

## Pruebas
```bash
npm test
```
Verifica el fallback/caché de geocodificación y el orden de paradas (OSRM y fallback local). No añade dependencias: usa `esbuild`, que ya viene con Vite.

## Desplegar gratis
- **Vercel**: importar el repo, framework Vite, build `npm run build`, output `dist`.
- **Netlify**: build `npm run build`, publish `dist`.
- **Cloudflare Pages**: build `npm run build`, output `dist`.

Para PWA instalable se requiere servir por HTTPS (Vercel/Netlify/Cloudflare lo dan por defecto).

## Notas de APIs gratuitas
- **Nominatim**: uso justo (máx. ~1 req/seg). La app geocodifica en serie con pausa de 1.1s.
- **OSRM demo** (`router.project-osrm.org`): uso de demostración; para producción monta tu propio OSRM o usa un proveedor.
- Si una dirección no se encuentra, corrígela o geocodifícala manualmente; el botón Waze también acepta búsqueda por texto como fallback.

## Estructura
```text
src/
  components/
    MapView.tsx        # Mapa Leaflet + pines + polyline
    SavedRoutes.tsx    # Listado de rutas guardadas
    StopCard.tsx       # Tarjeta de parada (editar, Waze, completar)
  hooks/
    useRoute.ts        # Estado y acciones de la ruta (persistido)
  services/
    geocoding.ts       # Nominatim (geocode/reverse)
    navigation.ts      # Deep links Waze / Google Maps
    routeOptimizer.ts  # OSRM trip + fallback NN+2-opt
    storage.ts         # localStorage
  utils/id.ts
  types.ts
  App.tsx
  main.tsx
  index.css
```
