import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Place } from './rides';

export type LatLng = { lat: number; lng: number };

type Props = {
  from: Place;
  to: Place;
  route: LatLng[];
  car: LatLng | null;
};

// Android/iOS: mapa ilustrativo com a mesma rota azul e pins.
// A versão web (MapView.web.tsx) usa Leaflet/OpenStreetMap real.
export default function MapView({ from, to, route, car }: Props) {
  const pts = route.length >= 2 ? route : [from, to];
  const lats = pts.map((p) => p.lat);
  const lngs = pts.map((p) => p.lng);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  const xy = (p: LatLng) => ({
    left: `${8 + ((p.lng - minLng) / Math.max(1e-6, maxLng - minLng)) * 84}%` as any,
    top: `${88 - ((p.lat - minLat) / Math.max(1e-6, maxLat - minLat)) * 76}%` as any,
  });
  return (
    <View style={styles.map}>
      {pts.filter((_, i) => i % Math.max(1, Math.floor(pts.length / 40)) === 0).map((p, i) => (
        <View key={i} style={[styles.routeDot, xy(p)]} />
      ))}
      <Text style={[styles.pin, xy(from)]}>⚫</Text>
      <Text style={[styles.pin, xy(to)]}>🔵</Text>
      {car && <Text style={[styles.carPin, xy(car)]}>🚗</Text>}
      <Text style={styles.label}>Mapa ilustrativo no app — versão web usa OpenStreetMap real</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  map: { flex: 1, width: '100%', backgroundColor: '#EDF1F6', position: 'relative', overflow: 'hidden' },
  routeDot: { position: 'absolute', width: 7, height: 7, borderRadius: 4, backgroundColor: '#2563EB', marginLeft: -3, marginTop: -3 },
  pin: { position: 'absolute', fontSize: 20, marginLeft: -10, marginTop: -10 },
  carPin: { position: 'absolute', fontSize: 30, marginLeft: -15, marginTop: -15 },
  label: { position: 'absolute', bottom: 8, left: 10, color: '#64748B', fontSize: 11 },
});
