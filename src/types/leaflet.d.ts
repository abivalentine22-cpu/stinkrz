// The raster fallback uses only this small subset of Leaflet's public API.
declare module 'leaflet' {
  type LatLng = [number, number];
  interface MapEvent { originalEvent?: Event; }
  interface Evented {
    on(event: string, callback: (event: MapEvent) => void): this;
    off(event: string, callback: (event: MapEvent) => void): this;
  }
  interface LeafletMap extends Evented {
    setView(center: LatLng, zoom: number): this;
    panTo(center: LatLng): this;
    flyTo(center: LatLng, zoom: number, options: {duration: number}): this;
    zoomIn(): this;
    zoomOut(): this;
    remove(): void;
  }
  interface TileLayer extends Evented { addTo(map: LeafletMap): this; }
  interface DivIcon { readonly _iconBrand?: never; }
  interface Marker {
    setLatLng(center: LatLng): this;
    addTo(map: LeafletMap): this;
    remove(): void;
  }
  export function map(container: HTMLElement, options: {zoomControl: boolean; attributionControl: boolean}): LeafletMap;
  export function tileLayer(url: string, options: {maxZoom: number; attribution: string}): TileLayer;
  export function divIcon(options: {html: HTMLElement; className: string; iconSize: LatLng; iconAnchor: LatLng}): DivIcon;
  export function marker(center: LatLng, options: {icon: DivIcon}): Marker;
}
