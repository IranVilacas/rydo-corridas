export type Place = { id: string; name: string; lat: number; lng: number };
export type Category = { id: string; name: string; desc: string; base: number; perKm: number; perMinute?: number; etaMin: number; icon: string };
export type CategoryPricing = { base: number; perKm: number; perMinute: number };
export type PricingConfig = { commissionPct: number; categories: Record<string, CategoryPricing> };
export const DEFAULT_PRICING: PricingConfig = {
  commissionPct: 20,
  categories: {
    basico: { base: 5.5, perKm: 1.9, perMinute: 0.25 },
    conforto: { base: 8.0, perKm: 2.7, perMinute: 0.35 },
    moto: { base: 4.0, perKm: 1.2, perMinute: 0.18 },
  },
};
export function categoriesWithPricing(pricing: PricingConfig): Category[] {
  return CATEGORIES.map((c) => ({ ...c, ...(pricing.categories[c.id] || {}) }));
}
export function splitFare(price: number, pricing: PricingConfig) {
  const commission = Math.round(price * (pricing.commissionPct / 100) * 100) / 100;
  return { commission, driverNet: Math.round((price - commission) * 100) / 100 };
}

// Locais reais (Rio das Ostras / Macaé - RJ): sugestões rápidas e fallback
// quando a busca do Nominatim não responde.
export const PLACES: Place[] = [
  { id: 'centro', name: 'Centro — Rio das Ostras', lat: -22.5269, lng: -41.9458 },
  { id: 'costazul', name: 'Praia de Costazul', lat: -22.531, lng: -41.925 },
  { id: 'pier', name: 'Píer de Costazul', lat: -22.5285, lng: -41.92 },
  { id: 'bosque', name: 'Bosque da Praia', lat: -22.518, lng: -41.938 },
  { id: 'marilea', name: 'Jardim Mariléa', lat: -22.505, lng: -41.955 },
  { id: 'cidade-praiana', name: 'Cidade Praiana', lat: -22.49, lng: -41.93 },
  { id: 'shopping', name: 'Shopping Plaza Rio das Ostras', lat: -22.512, lng: -41.935 },
  { id: 'rodoviaria', name: 'Rodoviária de Rio das Ostras', lat: -22.52, lng: -41.945 },
  { id: 'hospital', name: 'Hospital Municipal de Rio das Ostras', lat: -22.515, lng: -41.94 },
  { id: 'macae', name: 'Centro — Macaé', lat: -22.376, lng: -41.786 },
  { id: 'aeroporto-macae', name: 'Aeroporto de Macaé', lat: -22.343, lng: -41.766 },
];

export const CATEGORIES: Category[] = [
  { id: 'basico', name: 'Básico', desc: 'Carro comum, econômico para o dia a dia', base: 5.5, perKm: 1.9, etaMin: 4, icon: '🚗' },
  { id: 'conforto', name: 'Conforto', desc: 'Carros mais novos e espaçosos', base: 8.0, perKm: 2.7, etaMin: 6, icon: '🚙' },
  { id: 'moto', name: 'Moto', desc: 'Rápido no trânsito, 1 passageiro', base: 4.0, perKm: 1.2, etaMin: 3, icon: '🏍️' },
];

export const DRIVER = {
  name: 'Carlos M.',
  car: 'Hyundai HB20 prata',
  plate: 'RIO2A26',
  rating: 4.92,
  trips: 3120,
  photo: 'https://i.pravatar.cc/160?img=12',
};

export function haversineKm(a: Place, b: Place): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// Distância estimada por rua (linha reta × fator de malha viária).
// Quando o OSRM responde, o app usa a distância real da rota.
export function distanceKm(a: Place, b: Place): number {
  return Math.max(0.8, Math.round(haversineKm(a, b) * 1.3 * 10) / 10);
}

export function priceFor(km: number, cat: Category, minutes = 0): number {
  return Math.round((cat.base + cat.perKm * km + (cat.perMinute || 0) * minutes) * 100) / 100;
}

export function estimate(a: Place, b: Place, cat: Category): { km: number; price: number; minutes: number } {
  const km = distanceKm(a, b);
  const minutes = Math.max(3, Math.round(km * 2.4));
  return { km, price: priceFor(km, cat, minutes), minutes };
}

export function formatBRL(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
