export type Place = { id: string; name: string; x: number; y: number };
export type Category = { id: string; name: string; desc: string; base: number; perKm: number; etaMin: number; icon: string };

export const PLACES: Place[] = [
  { id: 'centro', name: 'Centro — Rio das Ostras', x: 50, y: 55 },
  { id: 'costazul', name: 'Praia de Costazul', x: 72, y: 68 },
  { id: 'costa-azul-pier', name: 'Píer de Costazul', x: 80, y: 60 },
  { id: 'bosque', name: 'Bosque da Praia', x: 38, y: 42 },
  { id: 'marilea', name: 'Jardim Mariléa', x: 30, y: 30 },
  { id: 'cidade-praiana', name: 'Cidade Praiana', x: 62, y: 25 },
  { id: 'shopping', name: 'Shopping Plaza Rio das Ostras', x: 55, y: 38 },
  { id: 'rodoviaria', name: 'Rodoviária de Rio das Ostras', x: 45, y: 48 },
  { id: 'hospital', name: 'Hospital Municipal', x: 58, y: 45 },
  { id: 'macae', name: 'Macaé — Centro', x: 15, y: 12 },
  { id: 'aeroporto-macae', name: 'Aeroporto de Macaé', x: 8, y: 20 },
];

export const CATEGORIES: Category[] = [
  { id: 'pop', name: 'Rydo Pop', desc: 'Econômico para o dia a dia', base: 5.5, perKm: 1.9, etaMin: 4, icon: '🚗' },
  { id: 'confort', name: 'Rydo Confort', desc: 'Carros mais novos e espaçosos', base: 8.0, perKm: 2.7, etaMin: 6, icon: '🚙' },
  { id: 'moto', name: 'Rydo Moto', desc: 'Rápido no trânsito, 1 passageiro', base: 4.0, perKm: 1.2, etaMin: 3, icon: '🏍️' },
];

export const DRIVERS = [
  { name: 'Carlos M.', car: 'Hyundai HB20 prata', plate: 'RIO2A26', rating: 4.92, trips: 3120 },
  { name: 'Fernanda S.', car: 'VW Polo branco', plate: 'OST4B18', rating: 4.97, trips: 1890 },
  { name: 'Roberto A.', car: 'Fiat Argo preto', plate: 'MAC7C42', rating: 4.88, trips: 4210 },
];

export function distanceKm(a: Place, b: Place): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.max(0.8, Math.round(Math.sqrt(dx * dx + dy * dy) * 0.22 * 10) / 10);
}

export function estimate(a: Place, b: Place, cat: Category): { km: number; price: number; minutes: number } {
  const km = distanceKm(a, b);
  const price = Math.round((cat.base + cat.perKm * km) * 100) / 100;
  const minutes = Math.max(3, Math.round(km * 2.4));
  return { km, price, minutes };
}

export function formatBRL(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
