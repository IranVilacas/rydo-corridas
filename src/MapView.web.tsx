import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Place } from './rides';

export type LatLng = { lat: number; lng: number };

type Props = {
  from: Place;
  to: Place;
  route: LatLng[];
  car: LatLng | null;
};

// Mapa real Leaflet/OpenStreetMap (tiles CARTO claros), sem chave de API paga.
// Leaflet vai embutido no bundle — só os tiles do mapa vêm da rede.
export default function MapView({ from, to, route, car }: Props) {
  const hostRef = useRef<any>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!hostRef.current) return;
    if (!mapRef.current) {
      mapRef.current = L.map(hostRef.current, { zoomControl: false });
      L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap &copy; CARTO',
        maxZoom: 19,
      }).addTo(mapRef.current);
      layerRef.current = L.layerGroup().addTo(mapRef.current);
    }
    const map = mapRef.current;
    const layer = layerRef.current!;
    layer.clearLayers();
    const pts = (route.length >= 2 ? route : [from, to]).map(
      (p) => [p.lat, p.lng] as [number, number]
    );
    L.polyline(pts, { color: '#2563EB', weight: 6, opacity: 0.95, lineJoin: 'round' }).addTo(layer);
    const pin = (color: string, label: string) =>
      L.divIcon({
        className: '',
        html: `<div style="width:26px;height:26px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;color:#fff;font:700 12px system-ui">${label}</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });
    L.marker([from.lat, from.lng], { icon: pin('#0F172A', 'A') }).addTo(layer);
    L.marker([to.lat, to.lng], { icon: pin('#2563EB', 'B') }).addTo(layer);
    if (car) {
      L.marker([car.lat, car.lng], {
        icon: L.divIcon({
          className: '',
          html: '<div style="font-size:30px;filter:drop-shadow(0 2px 4px rgba(0,0,0,.4))">🚗</div>',
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        }),
      }).addTo(layer);
    }
    map.fitBounds(L.latLngBounds(pts).pad(0.25));
    setTimeout(() => map.invalidateSize(), 60);
  }, [from, to, route, car]);

  return <View ref={hostRef} style={styles.map} />;
}

const styles = StyleSheet.create({
  map: { flex: 1, width: '100%', backgroundColor: '#E8EDF3', zIndex: 0 },
});
