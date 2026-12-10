import * as maplibre from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import * as leaflet from "leaflet";
import "maplibre-gl/dist/maplibre-gl.css";
import "leaflet/dist/leaflet.css";
import "./mapSurface.css";

function waitFor(target, event, signal, timeoutMs, errorEvent) {
  return new Promise((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); target.off(event, loaded); if (errorEvent) target.off(errorEvent, failed); signal?.removeEventListener('abort', aborted); };
    const loaded = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(new Error('Map renderer could not load')); };
    const aborted = () => { cleanup(); reject(new DOMException('Map closed', 'AbortError')); };
    const timer = setTimeout(failed, timeoutMs);
    target.on(event, loaded);
    if (errorEvent) target.on(errorEvent, failed);
    signal?.addEventListener('abort', aborted, { once: true });
    if (signal?.aborted) aborted();
  });
}

/** @param {HTMLElement} container @param {{signal?: AbortSignal, timeoutMs?: number, vector?: typeof maplibre, raster?: typeof leaflet}} [options] */
export async function createMapSurface(container, { signal, timeoutMs = 12000, vector = maplibre, raster = leaflet } = {}) {
  let vectorMap;
  try {
    // MapLibre 6 resolves an unbundled worker URL by default. Vite must emit it.
    vector.setWorkerUrl?.(maplibreWorkerUrl);
    vectorMap = new vector.Map({ container, style: 'https://tiles.openfreemap.org/styles/dark', center: [-122.675, 45.505], zoom: 13, attributionControl: {}, fadeDuration: 100 });
    await waitFor(vectorMap, 'load', signal, timeoutMs, 'error');
    return { map: vectorMap, createMarker: element => new vector.Marker({ element, anchor: 'bottom' }) };
  } catch (error) {
    vectorMap?.remove();
    if (signal?.aborted) throw error;
    // A failed WebGL constructor may leave a canvas in the same container.
    container.replaceChildren();
    container.classList.remove('maplibregl-map');
  }
  container.classList.add('stinkrz-raster-map');
  const native = raster.map(container, { zoomControl: false, attributionControl: true }).setView([45.505, -122.675], 13);
  const tiles = raster.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  });
  const ready = waitFor(tiles, 'tileload', signal, timeoutMs);
  tiles.addTo(native);
  try { await ready; } catch (error) { native.remove(); container.classList.remove('stinkrz-raster-map'); throw error; }
  const map = {
    on: (event, callback) => native.on(event, callback),
    setCenter: ([lng, lat]) => native.panTo([lat, lng]),
    flyTo: ({ center: [lng, lat], zoom, duration = 1000 }) => native.flyTo([lat, lng], zoom, { duration: duration / 1000 }),
    zoomIn: () => native.zoomIn(), zoomOut: () => native.zoomOut(), remove: () => { native.remove(); container.classList.remove('stinkrz-raster-map'); },
  };
  return { map, createMarker(element) {
    const marker = raster.marker([0, 0], { icon: raster.divIcon({ html: element, className: 'stinkrz-map-pin', iconSize: [44, 65], iconAnchor: [22, 65] }) });
    const adapter = {
      setLngLat([lng, lat]) { marker.setLatLng([lat, lng]); return adapter; },
      addTo() { marker.addTo(native); return adapter; },
      remove() { marker.remove(); },
    };
    return adapter;
  } };
}
