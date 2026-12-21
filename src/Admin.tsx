import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import {
  Ban, BarChart3, Car, Check, CircleDollarSign, LayoutDashboard, Percent,
  Route, Settings, ShieldCheck, TrendingUp, Users,
} from 'lucide-react-native';
import { CATEGORIES, PAYMENT_LABEL, PAYOUT_LABEL, PaymentMethod, PayoutStatus, PricingConfig, commissionPctFor, formatBRL, splitFare } from './rides';

// Status alinhados ao schema Supabase (drivers.status / rides.status).
export type DriverStatus = 'approved' | 'pending' | 'blocked' | 'needs_review';
export type DriverDocuments = { cnh: boolean; crlv: boolean; selfie: boolean; submittedAt?: string };
export type AdminDriver = {
  id: string; name: string; vehicle: string; plate: string; rating: number;
  status: DriverStatus; online: boolean; trips: number;
  documents?: DriverDocuments; // KYC: cnh_url/crlv_url/selfie_url no Supabase
};
export type LedgerStatus = 'searching' | 'accepted' | 'arrived' | 'in_progress' | 'completed' | 'cancelled';
export type LedgerRide = {
  id: string; passenger: string; driver: string; from: string; to: string;
  category: string; price: number; km: number; minutes: number;
  status: LedgerStatus; date: string; example?: boolean;
  paymentMethod?: PaymentMethod;   // rides.payment_method
  payoutStatus?: PayoutStatus;     // repasse ao motorista (withdrawals)
  cancellationFee?: number;
};

export const SEED_DRIVERS: AdminDriver[] = [
  { id: 'carlos', name: 'Carlos M.', vehicle: 'Hyundai HB20 prata', plate: 'RIO2A26', rating: 4.92, status: 'approved', online: false, trips: 3120, documents: { cnh: true, crlv: true, selfie: true } },
  { id: 'ana', name: 'Ana Paula S.', vehicle: 'Toyota Corolla branco', plate: 'RJO4B18', rating: 4.97, status: 'approved', online: true, trips: 1840, documents: { cnh: true, crlv: true, selfie: true } },
  { id: 'rafael', name: 'Rafael T.', vehicle: 'Honda CG 160 vermelha', plate: 'MAC7C42', rating: 4.85, status: 'approved', online: true, trips: 965, documents: { cnh: true, crlv: true, selfie: true } },
  { id: 'juliana', name: 'Juliana R.', vehicle: 'VW Polo cinza', plate: 'RIO9D31', rating: 0, status: 'pending', online: false, trips: 0, documents: { cnh: true, crlv: true, selfie: false } },
  { id: 'marcos', name: 'Marcos V.', vehicle: 'Fiat Argo preto', plate: 'MAC2E77', rating: 4.41, status: 'blocked', online: false, trips: 412, documents: { cnh: true, crlv: false, selfie: true } },
];

export const SEED_RIDES: LedgerRide[] = [
  { id: 'ex1', passenger: 'Mariana (exemplo)', driver: 'Carlos M.', from: 'Centro — Rio das Ostras', to: 'Praia de Costazul', category: 'Básico', price: 14.8, km: 3.1, minutes: 9, status: 'completed', date: 'Hoje', example: true, paymentMethod: 'pix', payoutStatus: 'paid' },
  { id: 'ex2', passenger: 'Pedro (exemplo)', driver: 'Ana Paula S.', from: 'Jardim Mariléa', to: 'Shopping Plaza Rio das Ostras', category: 'Conforto', price: 19.6, km: 3.4, minutes: 10, status: 'completed', date: 'Hoje', example: true, paymentMethod: 'card', payoutStatus: 'pending' },
  { id: 'ex3', passenger: 'Lucas (exemplo)', driver: 'Rafael T.', from: 'Cidade Praiana', to: 'Centro — Rio das Ostras', category: 'Moto', price: 11.9, km: 4.8, minutes: 12, status: 'completed', date: 'Hoje', example: true, paymentMethod: 'cash', payoutStatus: 'cash' },
  { id: 'ex4', passenger: 'Fernanda (exemplo)', driver: 'Carlos M.', from: 'Bosque da Praia', to: 'Rodoviária de Rio das Ostras', category: 'Básico', price: 12.4, km: 2.2, minutes: 7, status: 'cancelled', date: 'Hoje', example: true, paymentMethod: 'pix', payoutStatus: 'none', cancellationFee: 5 },
  { id: 'ex5', passenger: 'Bruno (exemplo)', driver: 'Ana Paula S.', from: 'Centro — Macaé', to: 'Aeroporto de Macaé', category: 'Conforto', price: 24.3, km: 5.1, minutes: 13, status: 'completed', date: 'Ontem', example: true, paymentMethod: 'card', payoutStatus: 'paid' },
  { id: 'ex6', passenger: 'Camila (exemplo)', driver: 'Rafael T.', from: 'Praia de Costazul', to: 'Hospital Municipal', category: 'Moto', price: 9.7, km: 2.9, minutes: 8, status: 'completed', date: 'Ontem', example: true, paymentMethod: 'pix', payoutStatus: 'pending' },
];

const BLUE = '#2563EB';
const BLACK = '#0F172A';
type Section = 'overview' | 'pricing' | 'drivers' | 'rides';
type RideFilter = 'all' | 'active' | 'completed' | 'cancelled';

const STATUS: Record<string, { label: string; bg: string; fg: string }> = {
  approved: { label: 'Aprovado', bg: '#DCFCE7', fg: '#166534' },
  pending: { label: 'Pendente', bg: '#FEF3C7', fg: '#92400E' },
  blocked: { label: 'Bloqueado', bg: '#FEE2E2', fg: '#991B1B' },
  needs_review: { label: 'Ajuste solicitado', bg: '#FFEDD5', fg: '#9A3412' },
  searching: { label: 'Procurando', bg: '#DBEAFE', fg: '#1D4ED8' },
  accepted: { label: 'A caminho', bg: '#DBEAFE', fg: '#1D4ED8' },
  arrived: { label: 'Chegou', bg: '#DBEAFE', fg: '#1D4ED8' },
  in_progress: { label: 'Em andamento', bg: '#DBEAFE', fg: '#1D4ED8' },
  completed: { label: 'Finalizada', bg: '#DCFCE7', fg: '#166534' },
  cancelled: { label: 'Cancelada', bg: '#FEE2E2', fg: '#991B1B' },
};

function Badge({ k }: { k: string }) {
  const st = STATUS[k] || STATUS.pending;
  return <View style={[a.badge, { backgroundColor: st.bg }]}><Text style={[a.badgeTxt, { color: st.fg }]}>{st.label}</Text></View>;
}

export default function Admin(p: {
  pricing: PricingConfig;
  onPricing: (pricing: PricingConfig) => void;
  drivers: AdminDriver[];
  onDrivers: (drivers: AdminDriver[]) => void;
  rides: LedgerRide[];
}) {
  const { width } = useWindowDimensions();
  const desktop = width >= 900;
  const [section, setSection] = useState<Section>('overview');
  const [filter, setFilter] = useState<RideFilter>('all');
  const [payFilter, setPayFilter] = useState<'all' | PaymentMethod>('all');

  const finished = p.rides.filter((r) => r.status === 'completed');
  const active = p.rides.filter((r) => !['completed', 'cancelled'].includes(r.status));
  const cancelled = p.rides.filter((r) => r.status === 'cancelled');
  const revenue = finished.reduce((sum, r) => sum + r.price, 0);
  const profit = finished.reduce((sum, r) => sum + splitFare(r.price, p.pricing, r.category).commission, 0);
  const online = p.drivers.filter((d) => d.online && d.status === 'approved').length;

  const byCategory = useMemo(() => CATEGORIES.map((c) => {
    const list = finished.filter((r) => r.category === c.name);
    return { name: c.name, count: list.length, revenue: list.reduce((s, r) => s + r.price, 0) };
  }), [p.rides]);
  const maxCount = Math.max(1, ...byCategory.map((c) => c.count));
  const maxRevenue = Math.max(1, ...byCategory.map((c) => c.revenue));

  const visibleRides = p.rides.filter((r) =>
    (filter === 'all' ? true
      : filter === 'active' ? !['completed', 'cancelled'].includes(r.status)
      : r.status === filter)
    && (payFilter === 'all' || (r.paymentMethod || 'pix') === payFilter));

  const nav: { id: Section; label: string; icon: any }[] = [
    { id: 'overview', label: 'Visão Geral', icon: LayoutDashboard },
    { id: 'pricing', label: 'Tarifas e Comissão', icon: Settings },
    { id: 'drivers', label: 'Motoristas', icon: Users },
    { id: 'rides', label: 'Corridas', icon: Route },
  ];

  return (
    <View style={[a.wrap, desktop && a.wrapDesktop]}>
      <View style={[a.sidebar, desktop ? a.sidebarDesktop : a.sidebarMobile]}>
        <View style={a.sideHead}>
          <ShieldCheck size={22} color="#FFFFFF" />
          <View>
            <Text style={a.sideTitle}>Rydo Admin</Text>
            <Text style={a.sideSub}>Painel administrativo</Text>
          </View>
        </View>
        <ScrollView horizontal={!desktop} showsHorizontalScrollIndicator={false} contentContainerStyle={!desktop ? a.navMobile : undefined}>
          {nav.map((n) => {
            const Icon = n.icon;
            const on = section === n.id;
            return (
              <TouchableOpacity key={n.id} style={[a.navBtn, on && a.navOn]} onPress={() => setSection(n.id)}>
                <Icon size={17} color={on ? '#FFFFFF' : '#CBD5E1'} />
                <Text style={[a.navTxt, on && { color: '#FFFFFF' }]}>{n.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        {desktop && <Text style={a.sideFoot}>Dados sincronizados com Passageiro e Motorista neste aparelho. Registros marcados “exemplo” são de demonstração.</Text>}
      </View>

      <ScrollView style={a.content} contentContainerStyle={a.contentInner} showsVerticalScrollIndicator={false}>
        {section === 'overview' && (
          <>
            <Text style={a.h1}>Visão Geral</Text>
            <Text style={a.lead}>Faturamento, comissão e operação do Rydo em tempo real.</Text>
            <View style={a.cards}>
              <Metric icon={CircleDollarSign} label="Faturamento Total" value={formatBRL(revenue)} detail={`${finished.length} corrida(s) finalizada(s)`} />
              <Metric icon={TrendingUp} label="Lucro da Plataforma" value={formatBRL(profit)} detail={`Comissão Básico/Conforto ${commissionPctFor(p.pricing, 'basico')}% · Moto ${commissionPctFor(p.pricing, 'moto')}%`} />
              <Metric icon={Route} label="Total de Corridas" value={String(p.rides.length)} detail={`${active.length} em andamento · ${finished.length} finalizadas · ${cancelled.length} canceladas`} />
              <Metric icon={Car} label="Motoristas Online agora" value={String(online)} detail={`${p.drivers.filter((d) => d.status === 'approved').length} aprovado(s) na plataforma`} />
            </View>

            <View style={a.panel}>
              <View style={a.panelHead}>
                <BarChart3 size={19} color={BLUE} />
                <Text style={a.h2}>Corridas e receita por categoria</Text>
              </View>
              <View style={a.legend}>
                <View style={a.legendItem}><View style={[a.swatch, { backgroundColor: BLUE }]} /><Text style={a.small}>Corridas finalizadas</Text></View>
                <View style={a.legendItem}><View style={[a.swatch, { backgroundColor: BLACK }]} /><Text style={a.small}>Receita</Text></View>
              </View>
              <View style={a.chart}>
                {byCategory.map((c) => (
                  <View key={c.name} style={a.chartCol}>
                    <Text style={a.chartValue}>{c.count} · {formatBRL(c.revenue)}</Text>
                    <View style={a.bars}>
                      <View style={[a.bar, { height: Math.max(6, (c.count / maxCount) * 130), backgroundColor: BLUE }]} />
                      <View style={[a.bar, { height: Math.max(6, (c.revenue / maxRevenue) * 130), backgroundColor: BLACK }]} />
                    </View>
                    <Text style={a.chartLabel}>{c.name}</Text>
                  </View>
                ))}
              </View>
            </View>
          </>
        )}

        {section === 'pricing' && <PricingEditor pricing={p.pricing} onPricing={p.onPricing} />}

        {section === 'drivers' && (
          <>
            <Text style={a.h1}>Motoristas</Text>
            <Text style={a.lead}>Revise os documentos (CNH, CRLV e selfie) e aprove, solicite ajuste ou bloqueie. Motorista bloqueado não fica online.</Text>
            <View style={a.panel}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View>
                  <View style={[a.tr, a.thead]}>
                    <Text style={[a.th, a.wName]}>Motorista</Text><Text style={[a.th, a.wVehicle]}>Veículo</Text>
                    <Text style={[a.th, a.wPlate]}>Placa</Text><Text style={[a.th, a.wSmall]}>Avaliação</Text>
                    <Text style={[a.th, a.wDocs]}>Documentos (KYC)</Text>
                    <Text style={[a.th, a.wStatus]}>Status</Text><Text style={[a.th, a.wActions]}>Ações</Text>
                  </View>
                  {p.drivers.map((d) => (
                    <View key={d.id} style={a.tr}>
                      <View style={a.wName}>
                        <Text style={a.tdStrong}>{d.name}</Text>
                        <Text style={a.small}>{d.online && d.status === 'approved' ? '🟢 Online agora' : 'Offline'} · {d.trips.toLocaleString('pt-BR')} corridas</Text>
                      </View>
                      <Text style={[a.td, a.wVehicle]}>{d.vehicle}</Text>
                      <Text style={[a.td, a.wPlate]}>{d.plate}</Text>
                      <Text style={[a.td, a.wSmall]}>{d.rating ? `⭐ ${d.rating.toFixed(2).replace('.', ',')}` : '—'}</Text>
                      <View style={a.wDocs}>
                        <Text style={a.small}>
                          {d.documents?.cnh ? '✅' : '⏳'} CNH · {d.documents?.crlv ? '✅' : '⏳'} CRLV · {d.documents?.selfie ? '✅' : '⏳'} Selfie
                        </Text>
                        {!!d.documents?.submittedAt && <Text style={a.small}>Enviado em {d.documents.submittedAt}</Text>}
                      </View>
                      <View style={a.wStatus}><Badge k={d.status} /></View>
                      <View style={[a.wActions, a.actions]}>
                        {d.status !== 'approved' && (
                          <TouchableOpacity style={[a.actionBtn, a.approve]} onPress={() => p.onDrivers(p.drivers.map((x) => x.id === d.id ? { ...x, status: 'approved' } : x))}>
                            <Check size={14} color="#FFFFFF" /><Text style={a.actionTxt}>Aprovar</Text>
                          </TouchableOpacity>
                        )}
                        {d.status !== 'needs_review' && d.status !== 'approved' && (
                          <TouchableOpacity style={[a.actionBtn, a.adjust]} onPress={() => p.onDrivers(p.drivers.map((x) => x.id === d.id ? { ...x, status: 'needs_review', online: false } : x))}>
                            <Text style={a.actionTxt}>Solicitar ajuste</Text>
                          </TouchableOpacity>
                        )}
                        {d.status !== 'blocked' && (
                          <TouchableOpacity style={[a.actionBtn, a.block]} onPress={() => p.onDrivers(p.drivers.map((x) => x.id === d.id ? { ...x, status: 'blocked', online: false } : x))}>
                            <Ban size={14} color="#FFFFFF" /><Text style={a.actionTxt}>Bloquear</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  ))}
                </View>
              </ScrollView>
            </View>
          </>
        )}

        {section === 'rides' && (
          <>
            <Text style={a.h1}>Histórico Geral de Corridas</Text>
            <Text style={a.lead}>Valor total, líquido do motorista e comissão retida pelo Rydo.</Text>
            <View style={a.filters}>
              {([
                ['all', 'Todas'], ['active', 'Em andamento'], ['completed', 'Finalizadas'], ['cancelled', 'Canceladas'],
              ] as [RideFilter, string][]).map(([id, label]) => (
                <TouchableOpacity key={id} style={[a.filterBtn, filter === id && a.filterOn]} onPress={() => setFilter(id)}>
                  <Text style={[a.filterTxt, filter === id && { color: '#FFFFFF' }]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={a.filters}>
              {([
                ['all', 'Pagamento: todos'], ['pix', 'Pix'], ['card', 'Cartão'], ['cash', 'Dinheiro'],
              ] as ['all' | PaymentMethod, string][]).map(([id, label]) => (
                <TouchableOpacity key={id} style={[a.filterBtn, payFilter === id && a.filterOn]} onPress={() => setPayFilter(id)}>
                  <Text style={[a.filterTxt, payFilter === id && { color: '#FFFFFF' }]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={a.panel}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View>
                  <View style={[a.tr, a.thead]}>
                    <Text style={[a.th, a.wPeople]}>Passageiro / Motorista</Text>
                    <Text style={[a.th, a.wRoute]}>Origem → Destino</Text>
                    <Text style={[a.th, a.wStatus]}>Status</Text>
                    <Text style={[a.th, a.wPay]}>Pagamento</Text>
                    <Text style={[a.th, a.wMoney]}>Valor total</Text>
                    <Text style={[a.th, a.wMoney]}>Líquido motorista</Text>
                    <Text style={[a.th, a.wMoney]}>Comissão Rydo</Text>
                    <Text style={[a.th, a.wPay]}>Repasse</Text>
                  </View>
                  {visibleRides.length === 0 && <Text style={a.empty}>Nenhuma corrida neste filtro ainda.</Text>}
                  {visibleRides.map((r) => {
                    const split = splitFare(r.price, p.pricing, r.category);
                    return (
                      <View key={r.id} style={a.tr}>
                        <View style={a.wPeople}>
                          <Text style={a.tdStrong}>{r.passenger}</Text>
                          <Text style={a.small}>{r.driver} · {r.category} · {r.date}</Text>
                        </View>
                        <View style={a.wRoute}>
                          <Text style={a.td}>{r.from}</Text>
                          <Text style={a.small}>→ {r.to} · {r.km} km · ~{r.minutes} min</Text>
                        </View>
                        <View style={a.wStatus}><Badge k={r.status} /></View>
                        <Text style={[a.td, a.wPay]}>{PAYMENT_LABEL[r.paymentMethod || 'pix']}</Text>
                        <Text style={[a.tdStrong, a.wMoney]}>{formatBRL(r.price)}</Text>
                        <Text style={[a.td, a.wMoney]}>{r.status === 'completed' ? formatBRL(split.driverNet) : '—'}</Text>
                        <Text style={[a.td, a.wMoney]}>{r.status === 'completed' ? formatBRL(split.commission) : '—'}</Text>
                        <View style={a.wPay}>
                          <Text style={a.td}>{PAYOUT_LABEL[r.payoutStatus || (r.status === 'completed' ? 'pending' : r.status === 'cancelled' ? 'none' : 'awaiting')]}</Text>
                          {!!r.cancellationFee && <Text style={a.small}>Taxa cancelamento {formatBRL(r.cancellationFee)}</Text>}
                        </View>
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Metric({ icon: Icon, label, value, detail }: any) {
  return (
    <View style={a.metric}>
      <View style={a.metricIcon}><Icon size={21} color={BLUE} /></View>
      <Text style={a.metricLabel}>{label}</Text>
      <Text style={a.metricValue}>{value}</Text>
      <Text style={a.small}>{detail}</Text>
    </View>
  );
}

function parseNumber(text: string): number | null {
  const clean = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text;
  const n = Number(clean);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function showNumber(n: number): string {
  return String(n).replace('.', ',');
}

function PricingEditor({ pricing, onPricing }: { pricing: PricingConfig; onPricing: (p: PricingConfig) => void }) {
  const [saved, setSaved] = useState(false);
  const [draft, setDraft] = useState<PricingConfig>(pricing);
  useEffect(() => { setDraft(pricing); }, [JSON.stringify(pricing)]);

  function apply(next: PricingConfig) {
    setDraft(next);
    onPricing(next);
    setSaved(true);
  }
  function field(label: string, value: number, onValue: (n: number) => void, suffix: string) {
    return (
      <View style={a.field}>
        <Text style={a.fieldLabel}>{label}</Text>
        <View style={a.inputWrap}>
          <TextInput
            style={a.input}
            defaultValue={showNumber(value)}
            keyboardType="decimal-pad"
            onChangeText={(t) => { const n = parseNumber(t); if (n !== null) onValue(n); }}
          />
          <Text style={a.suffix}>{suffix}</Text>
        </View>
      </View>
    );
  }

  return (
    <>
      <Text style={a.h1}>Tarifas e Comissão</Text>
      <Text style={a.lead}>Alterou, salvou: o Modo Passageiro recalcula os preços na hora e o líquido do motorista usa a nova comissão.</Text>
      <View style={a.panel}>
        <View style={a.panelHead}><Percent size={19} color={BLUE} /><Text style={a.h2}>Comissão e cancelamento</Text></View>
        <View style={a.fieldsRow}>
          {field('Taxa de cancelamento (após aceite)', draft.cancellationFee ?? 5, (n) => apply({ ...draft, cancellationFee: n }), 'R$')}
        </View>
        <Text style={a.small}>A comissão é por categoria (pricing_settings): Básico/Conforto {commissionPctFor(draft, 'basico')}%, Moto {commissionPctFor(draft, 'moto')}%. Numa corrida Básico de {formatBRL(20)}, o Rydo retém {formatBRL(splitFare(20, draft, 'basico').commission)} e o motorista recebe {formatBRL(splitFare(20, draft, 'basico').driverNet)}.</Text>
      </View>
      {CATEGORIES.map((c) => {
        const cp = draft.categories[c.id];
        const update = (patch: Partial<typeof cp>) => apply({ ...draft, categories: { ...draft.categories, [c.id]: { ...cp, ...patch } } });
        return (
          <View key={c.id} style={a.panel}>
            <View style={a.panelHead}><Car size={19} color={BLUE} /><Text style={a.h2}>{c.name}</Text></View>
            <View style={a.fieldsRow}>
              {field('Bandeirada (base)', cp.base, (n) => update({ base: n }), 'R$')}
              {field('Valor por km', cp.perKm, (n) => update({ perKm: n }), 'R$/km')}
              {field('Valor por minuto', cp.perMinute, (n) => update({ perMinute: n }), 'R$/min')}
              {field('Comissão do app', cp.commissionPct ?? draft.commissionPct, (n) => update({ commissionPct: Math.min(90, n) }), '%')}
            </View>
          </View>
        );
      })}
      <TouchableOpacity style={a.saveBtn} onPress={() => { onPricing(draft); setSaved(true); }}>
        <Check size={18} color="#FFFFFF" />
        <Text style={a.saveTxt}>{saved ? 'Salvo — preços atualizados ✓' : 'Salvar tarifas'}</Text>
      </TouchableOpacity>
    </>
  );
}

const a = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#F8FAFC' },
  wrapDesktop: { flexDirection: 'row' },
  sidebar: { backgroundColor: BLACK },
  sidebarDesktop: { width: 248, padding: 20, gap: 18 },
  sidebarMobile: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 10, gap: 10 },
  sideHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sideTitle: { color: '#FFFFFF', fontSize: 19, fontWeight: '900' },
  sideSub: { color: '#94A3B8', fontSize: 12 },
  navMobile: { gap: 8, paddingRight: 8 },
  navBtn: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 11, paddingHorizontal: 13, borderRadius: 12 },
  navOn: { backgroundColor: BLUE },
  navTxt: { color: '#CBD5E1', fontWeight: '700', fontSize: 14 },
  sideFoot: { color: '#94A3B8', fontSize: 12, lineHeight: 17, marginTop: 'auto' as any },
  content: { flex: 1 },
  contentInner: { padding: 18, paddingBottom: 36, maxWidth: 1180, width: '100%', alignSelf: 'center' },
  h1: { color: BLACK, fontSize: 27, fontWeight: '900' },
  h2: { color: BLACK, fontSize: 17, fontWeight: '900' },
  lead: { color: '#64748B', fontSize: 14, marginTop: 5, marginBottom: 18, lineHeight: 20 },
  small: { color: '#64748B', fontSize: 12, lineHeight: 17 },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginBottom: 16 },
  metric: { flexGrow: 1, flexBasis: 220, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 18, padding: 18 },
  metricIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  metricLabel: { color: '#64748B', fontSize: 13, fontWeight: '800', textTransform: 'uppercase' },
  metricValue: { color: BLACK, fontSize: 30, fontWeight: '900', marginVertical: 4 },
  panel: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 18, padding: 18, marginBottom: 16 },
  panelHead: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 14 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 18, marginBottom: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  swatch: { width: 12, height: 12, borderRadius: 3 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-around', minHeight: 205, paddingTop: 10 },
  chartCol: { alignItems: 'center', flex: 1 },
  chartValue: { color: BLACK, fontWeight: '800', fontSize: 12, marginBottom: 8, textAlign: 'center' },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 7, height: 132 },
  bar: { width: 34, borderTopLeftRadius: 8, borderTopRightRadius: 8 },
  chartLabel: { color: BLACK, fontWeight: '800', marginTop: 10 },
  fieldsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  field: { flexGrow: 1, flexBasis: 180, marginBottom: 12 },
  fieldLabel: { color: '#475569', fontSize: 13, fontWeight: '800', marginBottom: 7 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: '#E2E8F0', borderRadius: 13, paddingHorizontal: 13, backgroundColor: '#FFFFFF' },
  input: { flex: 1, color: BLACK, fontSize: 17, fontWeight: '800', paddingVertical: 13, outlineStyle: 'none' as any },
  suffix: { color: BLUE, fontWeight: '900', fontSize: 13 },
  saveBtn: { backgroundColor: BLUE, borderRadius: 15, padding: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  saveTxt: { color: '#FFFFFF', fontWeight: '900', fontSize: 15 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  filterBtn: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 999, paddingVertical: 9, paddingHorizontal: 15 },
  filterOn: { backgroundColor: BLUE, borderColor: BLUE },
  filterTxt: { color: BLACK, fontWeight: '800', fontSize: 13 },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: '#F1F5F9', minWidth: 1180 },
  thead: { paddingVertical: 9, borderBottomColor: '#E2E8F0' },
  th: { color: '#64748B', fontSize: 12, fontWeight: '900', textTransform: 'uppercase' },
  td: { color: '#334155', fontSize: 14 },
  tdStrong: { color: BLACK, fontSize: 14, fontWeight: '800' },
  wName: { width: 190 }, wVehicle: { width: 190 }, wPlate: { width: 90 }, wSmall: { width: 95 },
  wStatus: { width: 145 }, wActions: { width: 330 }, wDocs: { width: 210 }, wPay: { width: 150 }, wPeople: { width: 205 }, wRoute: { width: 280 }, wMoney: { width: 125 },
  badge: { alignSelf: 'flex-start', borderRadius: 999, paddingVertical: 5, paddingHorizontal: 10 },
  badgeTxt: { fontSize: 12, fontWeight: '900' },
  actions: { flexDirection: 'row', gap: 8 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 10, paddingVertical: 9, paddingHorizontal: 12 },
  approve: { backgroundColor: BLUE },
  block: { backgroundColor: BLACK },
  adjust: { backgroundColor: '#D97706' },
  actionTxt: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  empty: { color: '#64748B', paddingVertical: 18 },
});
