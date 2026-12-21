export type Place = { id: string; name: string; lat: number; lng: number };
export type Category = { id: string; name: string; desc: string; base: number; perKm: number; perMinute?: number; etaMin: number; icon: string };
export type CategoryPricing = { base: number; perKm: number; perMinute: number; commissionPct?: number };
export type PricingConfig = {
  commissionPct: number;
  // Taxa simbólica cobrada do passageiro ao cancelar depois que o motorista
  // aceitou (configurável no Admin). 0 desliga a taxa.
  cancellationFee: number;
  categories: Record<string, CategoryPricing>;
};
// Tarifas iniciais alinhadas à tabela pricing_settings do Supabase
// (schema colado por Iran): comissão por categoria e taxa de cancelamento.
export const DEFAULT_PRICING: PricingConfig = {
  commissionPct: 15,
  cancellationFee: 5,
  categories: {
    basico: { base: 4.5, perKm: 1.8, perMinute: 0.25, commissionPct: 15 },
    conforto: { base: 6.5, perKm: 2.4, perMinute: 0.35, commissionPct: 15 },
    moto: { base: 3.0, perKm: 1.1, perMinute: 0.15, commissionPct: 12 },
  },
};
export function categoriesWithPricing(pricing: PricingConfig): Category[] {
  return CATEGORIES.map((c) => ({ ...c, ...(pricing.categories[c.id] || {}) }));
}
export function commissionPctFor(pricing: PricingConfig, categoryIdOrName?: string): number {
  const byName = CATEGORIES.find((c) => c.name === categoryIdOrName)?.id;
  const key = categoryIdOrName && pricing.categories[categoryIdOrName] ? categoryIdOrName : byName;
  return (key ? pricing.categories[key]?.commissionPct : undefined) ?? pricing.commissionPct;
}
export function splitFare(price: number, pricing: PricingConfig, categoryIdOrName?: string) {
  const commission = Math.round(price * (commissionPctFor(pricing, categoryIdOrName) / 100) * 100) / 100;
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
  { id: 'basico', name: 'Básico', desc: 'Carro comum, econômico para o dia a dia', base: 4.5, perKm: 1.8, etaMin: 4, icon: '🚗' },
  { id: 'conforto', name: 'Conforto', desc: 'Carros mais novos e espaçosos', base: 6.5, perKm: 2.4, etaMin: 6, icon: '🚙' },
  { id: 'moto', name: 'Moto', desc: 'Rápido no trânsito, 1 passageiro', base: 3.0, perKm: 1.1, etaMin: 3, icon: '🏍️' },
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

// ---------------- Pagamento, segurança e comunicação (simulados) ----------------
// INTEGRAÇÃO FUTURA: trocar estas simulações por gateway real
// (Mercado Pago / Asaas / Stripe) via backend — nunca colocar chave secreta
// no app. O Pix real exige cobrança criada no servidor (txid + QR dinâmico);
// o repasse ao motorista exige conta de pagamento e KYC aprovados.
export type PaymentMethod = 'pix' | 'card' | 'cash';
export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  pix: 'Pix',
  card: 'Cartão',
  cash: 'Dinheiro',
};
export type PayoutStatus = 'awaiting' | 'pending' | 'paid' | 'cash' | 'none';
export const PAYOUT_LABEL: Record<PayoutStatus, string> = {
  awaiting: 'Aguardando corrida',
  pending: 'Repasse pendente',
  paid: 'Repassado ao motorista',
  cash: 'Recebido em dinheiro',
  none: 'Sem repasse',
};

// Código Pix copia-e-cola SIMULADO (não é cobrável). Serve só para demonstrar
// o fluxo; o payload real virá do gateway.
export function simulatedPixPayload(rideId: string, amount: number): string {
  const cents = Math.round(amount * 100);
  return `00020126RYDO-SIMULADO52040000530398654${String(cents).padStart(6, '0')}5802BR5913RYDO TESTES6009RIO D OSTRAS62${rideId.slice(-8)}6304SIMU`;
}

// PIN de embarque de 4 dígitos: passageiro mostra, motorista confirma antes
// de iniciar a viagem (evita embarque na corrida errada).
export function generatePin(random: () => number = Math.random): string {
  return String(Math.floor(1000 + random() * 9000));
}
export function pinMatches(pin: string | undefined, typed: string): boolean {
  return !!pin && typed.trim() === pin;
}

export type ChatMessage = {
  id: string; rideId: string; from: 'passenger' | 'driver';
  text: string; at: string; readByPassenger: boolean; readByDriver: boolean;
};
export const QUICK_MESSAGES = ['Estou chegando', 'Na portaria', 'Camiseta azul', 'Pode buzinar, por favor', 'Estou te vendo'];

export type Withdrawal = { id: string; amount: number; at: string; status: 'paid' | 'pending' };
export type Wallet = {
  available: number;      // saldo liberado para saque via Pix
  commissionTotal: number; // comissão já descontada pelo app
  withdrawals: Withdrawal[];
};
export const EMPTY_WALLET: Wallet = { available: 0, commissionTotal: 0, withdrawals: [] };

// Saque simulado: move o saldo disponível para o histórico. No real, isto
// chamaria o gateway (Pix payout) a partir do backend.
export function requestWithdrawal(wallet: Wallet, at: string): { wallet: Wallet; withdrawal: Withdrawal | null } {
  const amount = Math.round(wallet.available * 100) / 100;
  if (amount <= 0) return { wallet, withdrawal: null };
  const withdrawal: Withdrawal = { id: `saque-${Date.now()}`, amount, at, status: 'paid' };
  return {
    wallet: { ...wallet, available: 0, withdrawals: [withdrawal, ...wallet.withdrawals] },
    withdrawal,
  };
}
