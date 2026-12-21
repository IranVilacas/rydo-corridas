import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image, Linking, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import {
  Banknote, Bike, Car, Check, Clock, Copy, CreditCard, FileCheck2, History, MapPin, MessageCircle,
  Navigation, Power, QrCode, Share2, ShieldCheck, Siren, Star, User, Wallet as WalletIcon, X,
} from 'lucide-react-native';
import MapView, { LatLng } from './src/MapView';
import {
  PLACES, CATEGORIES, DEFAULT_PRICING, DRIVER, EMPTY_WALLET, PAYMENT_LABEL, QUICK_MESSAGES,
  categoriesWithPricing, estimate, generatePin, pinMatches, priceFor, requestWithdrawal,
  simulatedPixPayload, formatBRL, splitFare,
  ChatMessage, PaymentMethod, PayoutStatus, Place, Category, PricingConfig, Wallet,
} from './src/rides';
import Admin, { AdminDriver, LedgerRide, SEED_DRIVERS, SEED_RIDES } from './src/Admin';
import { supabase, supabaseConfigured } from './src/supabase';

type Mode = 'passenger' | 'driver' | 'admin';
// Status alinhados a rides.status no Supabase.
type RideStatus = 'searching' | 'accepted' | 'arrived' | 'in_progress' | 'completed';
type Ride = {
  id: string; from: Place; to: Place; category: string; categoryId: string; price: number;
  km: number; minutes: number; status: RideStatus; pay: string; createdAt: string;
  paymentMethod: PaymentMethod; payoutStatus: PayoutStatus;
  pin?: string; pinVerified?: boolean; // rides.boarding_pin
};
type HistoryItem = { id: string; from: string; to: string; category: string; price: number; rating: number; date: string };
type SosIncident = { id: string; rideId?: string; by: Mode; at: string; note: string };
type Persisted = {
  ride: Ride | null; history: HistoryItem[]; earnings: number; driverTrips: number; online: boolean;
  pricing?: PricingConfig; drivers?: AdminDriver[]; ledger?: LedgerRide[];
  wallet?: Wallet; messages?: ChatMessage[]; incidents?: SosIncident[];
};

const SAVED_CARDS = ['Visa •••• 4242', 'Mastercard •••• 5555'];

// Bipe suave via Web Audio (sem arquivo externo). No nativo, fica silencioso
// até ligar expo-av/notificações push. INTEGRAÇÃO: Supabase Realtime em
// rides/messages dispara este alerta quando o backend estiver conectado.
function beep(times = 1) {
  try {
    const AC = (globalThis as any).AudioContext || (globalThis as any).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    for (let i = 0; i < times; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.08, ctx.currentTime + i * 0.22);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.22 + 0.18);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.22);
      osc.stop(ctx.currentTime + i * 0.22 + 0.2);
    }
  } catch { /* navegador bloqueou áudio sem interação */ }
}

async function copyText(text: string): Promise<boolean> {
  try {
    const nav = (globalThis as any).navigator;
    if (nav?.clipboard?.writeText) { await nav.clipboard.writeText(text); return true; }
  } catch { /* segue sem copiar */ }
  return false;
}
const STORE_KEY = 'rydo-state-v2';
const STATUS_LABEL: Record<RideStatus, string> = {
  searching: 'Procurando motorista...',
  accepted: 'Motorista a caminho — indo até você',
  arrived: 'Motorista chegou ao local de embarque',
  in_progress: 'Em viagem',
  completed: 'Corrida finalizada',
};

export default function App() {
  const [mode, setMode] = useState<Mode>('passenger');
  const [from, setFrom] = useState<Place>(PLACES[0]);
  const [to, setTo] = useState<Place>(PLACES[1]);
  const [cat, setCat] = useState<Category>(CATEGORIES[0]);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('pix');
  const [savedCard, setSavedCard] = useState(SAVED_CARDS[0]);
  const [wallet, setWallet] = useState<Wallet>(EMPTY_WALLET);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [incidents, setIncidents] = useState<SosIncident[]>([]);
  const [route, setRoute] = useState<LatLng[]>([]);
  const [routeInfo, setRouteInfo] = useState<{ km: number; minutes: number } | null>(null);
  const [ride, setRide] = useState<Ride | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [earnings, setEarnings] = useState(0);
  const [driverTrips, setDriverTrips] = useState(0);
  const [online, setOnline] = useState(false);
  const [pricing, setPricing] = useState<PricingConfig>(DEFAULT_PRICING);
  const [drivers, setDrivers] = useState<AdminDriver[]>(SEED_DRIVERS);
  const [ledger, setLedger] = useState<LedgerRide[]>(SEED_RIDES);
  const [stars, setStars] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [gpsMsg, setGpsMsg] = useState('');
  const [carPos, setCarPos] = useState<LatLng | null>(null);
  const animRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ---- estado persistente compartilhado passageiro <-> motorista ----
  useEffect(() => {
    AsyncStorage.getItem(STORE_KEY)
      .then((v) => {
        if (v) {
          const p: Persisted = JSON.parse(v);
          // Migração de estados antigos (in_trip/finished -> in_progress/completed)
          const migrateStatus = (st: string) =>
            st === 'in_trip' ? 'in_progress' : st === 'finished' ? 'completed' : st;
          if (p.ride) {
            const r: any = p.ride;
            setRide({
              ...r, status: migrateStatus(r.status),
              categoryId: r.categoryId || 'basico',
              paymentMethod: r.paymentMethod || 'pix',
              payoutStatus: r.payoutStatus || 'awaiting',
              pin: r.pin || (r.status !== 'searching' ? generatePin() : undefined),
            });
          }
          setHistory(p.history || []);
          setEarnings(p.earnings || 0); setDriverTrips(p.driverTrips || 0); setOnline(!!p.online);
          if (p.pricing) {
            setPricing({
              ...DEFAULT_PRICING, ...p.pricing,
              cancellationFee: p.pricing.cancellationFee ?? DEFAULT_PRICING.cancellationFee,
              categories: { ...DEFAULT_PRICING.categories, ...p.pricing.categories },
            });
          }
          if (p.drivers?.length) {
            setDrivers(p.drivers.map((d: any) => ({
              ...d,
              status: d.status === 'needs_review' || d.status === 'pending' || d.status === 'blocked' ? d.status : 'approved',
              documents: d.documents || SEED_DRIVERS.find((s) => s.id === d.id)?.documents,
            })));
          }
          if (p.ledger?.length) {
            setLedger(p.ledger.map((r: any) => ({
              ...r, status: migrateStatus(r.status),
              paymentMethod: r.paymentMethod || 'pix',
              payoutStatus: r.payoutStatus || (migrateStatus(r.status) === 'completed' ? 'pending' : 'awaiting'),
            })));
          }
          setWallet(p.wallet || { ...EMPTY_WALLET, available: p.earnings || 0 });
          setMessages(p.messages || []);
          setIncidents(p.incidents || []);
        }
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (!loaded) return;
    const p: Persisted = { ride, history, earnings, driverTrips, online, pricing, drivers, ledger, wallet, messages, incidents };
    AsyncStorage.setItem(STORE_KEY, JSON.stringify(p)).catch(() => {});
  }, [loaded, ride, history, earnings, driverTrips, online, pricing, drivers, ledger, wallet, messages, incidents]);

  // ---- rota real via OSRM (grátis, sem chave); fallback estimativa ----
  const activeFrom = ride ? ride.from : from;
  const activeTo = ride ? ride.to : to;
  useEffect(() => {
    let cancelled = false;
    const url = `https://router.project-osrm.org/route/v1/driving/${activeFrom.lng},${activeFrom.lat};${activeTo.lng},${activeTo.lat}?overview=full&geometries=geojson`;
    fetch(url)
      .then((r) => r.json())
      .then((j) => {
        if (cancelled) return;
        const r0 = j?.routes?.[0];
        if (r0?.geometry?.coordinates?.length) {
          setRoute(r0.geometry.coordinates.map((c: number[]) => ({ lat: c[1], lng: c[0] })));
          setRouteInfo({
            km: Math.round((r0.distance / 1000) * 10) / 10,
            minutes: Math.max(3, Math.round(r0.duration / 60)),
          });
        } else throw new Error('sem rota');
      })
      .catch(() => {
        if (cancelled) return;
        setRoute([activeFrom, activeTo]);
        const e = estimate(activeFrom, activeTo, CATEGORIES[0]);
        setRouteInfo({ km: e.km, minutes: e.minutes });
      });
    return () => { cancelled = true; };
  }, [activeFrom, activeTo]);

  const categories = categoriesWithPricing(pricing);
  const activeCat = categories.find((c) => c.id === cat.id) || categories[0];
  const km = routeInfo?.km ?? estimate(from, to, activeCat).km;
  const minutes = routeInfo?.minutes ?? estimate(from, to, activeCat).minutes;

  // ---- animação do carro no mapa conforme o status ----
  useEffect(() => {
    if (animRef.current) clearInterval(animRef.current);
    if (!ride || ride.status === 'searching' || ride.status === 'completed' || route.length < 2) {
      setCarPos(ride && ride.status !== 'searching' ? { lat: ride.from.lat, lng: ride.from.lng } : null);
      return;
    }
    if (ride.status === 'arrived') { setCarPos({ lat: ride.from.lat, lng: ride.from.lng }); return; }
    const start = Date.now();
    const dur = ride.status === 'accepted' ? 9000 : 14000;
    animRef.current = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / dur);
      const idx = ride.status === 'accepted'
        ? Math.floor((1 - p) * Math.min(30, route.length - 1))
        : Math.floor(p * (route.length - 1));
      const pt = route[Math.max(0, Math.min(route.length - 1, idx))];
      if (pt) setCarPos(pt);
      if (p >= 1 && animRef.current) clearInterval(animRef.current);
    }, 250);
    return () => { if (animRef.current) clearInterval(animRef.current); };
  }, [ride?.status, route]);

  async function useMyLocation() {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') { setGpsMsg('Permissão de localização negada — usando local simulado.'); return; }
      const pos = await Location.getCurrentPositionAsync({});
      setFrom({ id: 'gps', name: 'Minha localização atual', lat: pos.coords.latitude, lng: pos.coords.longitude });
      setGpsMsg('📍 Origem definida pelo seu GPS.');
    } catch {
      setGpsMsg('GPS indisponível aqui — usando local simulado.');
    }
  }

  function requestRide() {
    const id = String(Date.now());
    const price = priceFor(km, activeCat, minutes);
    const pay = payMethod === 'pix' ? 'Pix' : payMethod === 'card' ? `Cartão ${savedCard}` : 'Dinheiro';
    // INTEGRAÇÃO FUTURA (gateway): aqui o backend criaria a cobrança Pix/
    // cartão (Mercado Pago/Asaas/Stripe) e gravaria rides.payment_status.
    // Hoje é tudo simulado — nenhuma cobrança real.
    setRide({
      id, from, to, category: activeCat.name, categoryId: activeCat.id,
      price, km, minutes, status: 'searching', pay,
      paymentMethod: payMethod, payoutStatus: 'awaiting',
      createdAt: new Date().toISOString(),
    });
    setLedger((l) => [{
      id, passenger: 'Você (passageiro)', driver: DRIVER.name,
      from: from.name, to: to.name, category: activeCat.name,
      price, km, minutes, status: 'searching', date: new Date().toLocaleString('pt-BR'),
      paymentMethod: payMethod, payoutStatus: 'awaiting',
    }, ...l]);
    setStars(0);
    beep(1);
  }

  function setLedgerStatus(id: string, status: LedgerRide['status'], extra?: Partial<LedgerRide>) {
    setLedger((l) => l.map((r) => (r.id === id ? { ...r, status, ...extra } : r)));
  }

  // Cancelamento: sem taxa enquanto procura; depois do aceite, taxa
  // simbólica configurável no Admin (pricing.cancellationFee).
  function cancelRide(withFee: boolean) {
    if (!ride) return;
    const fee = withFee ? (pricing.cancellationFee ?? 0) : 0;
    setLedgerStatus(ride.id, 'cancelled', {
      cancellationFee: fee || undefined,
      payoutStatus: fee > 0 ? 'pending' : 'none',
    });
    if (fee > 0) {
      const split = splitFare(fee, pricing, ride.categoryId);
      setWallet((w) => ({
        ...w,
        available: Math.round((w.available + split.driverNet) * 100) / 100,
        commissionTotal: Math.round((w.commissionTotal + split.commission) * 100) / 100,
      }));
      setEarnings((e) => Math.round((e + split.driverNet) * 100) / 100);
    }
    setRide(null);
  }

  function sendMessage(fromMode: 'passenger' | 'driver', text: string) {
    if (!ride || !text.trim()) return;
    // INTEGRAÇÃO FUTURA: insert em public.messages + Realtime (schema.sql).
    setMessages((m) => [...m, {
      id: String(Date.now()), rideId: ride.id, from: fromMode,
      text: text.trim(), at: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      readByPassenger: fromMode === 'passenger', readByDriver: fromMode === 'driver',
    }]);
    beep(1);
  }

  function markChatRead(forMode: 'passenger' | 'driver') {
    setMessages((m) => m.map((x) => x.rideId === ride?.id
      ? { ...x, ...(forMode === 'passenger' ? { readByPassenger: true } : { readByDriver: true }) }
      : x));
  }

  function registerSos(by: Mode) {
    // INTEGRAÇÃO FUTURA: insert em public.sos_alerts com lat/lng do GPS.
    setIncidents((list) => [{
      id: String(Date.now()), rideId: ride?.id, by,
      at: new Date().toLocaleString('pt-BR'),
      note: ride ? `SOS na corrida ${ride.from.name} → ${ride.to.name} (${DRIVER.plate})` : 'SOS acionado sem corrida ativa',
    }, ...list]);
  }

  function withdraw() {
    const { wallet: next, withdrawal } = requestWithdrawal(wallet, new Date().toLocaleString('pt-BR'));
    if (!withdrawal) return;
    setWallet(next);
    setLedger((l) => l.map((r) => r.payoutStatus === 'pending' ? { ...r, payoutStatus: 'paid' } : r));
    if (ride) setRide({ ...ride, payoutStatus: ride.payoutStatus === 'pending' ? 'paid' : ride.payoutStatus });
  }

  function submitKyc(docs: { cnh: boolean; crlv: boolean; selfie: boolean }) {
    // INTEGRAÇÃO FUTURA: upload real para o bucket privado driver-documents
    // e update em public.drivers (cnh_url/crlv_url/selfie_url, status pending).
    setDrivers((ds) => ds.map((d) => d.id === 'carlos'
      ? { ...d, status: 'pending', online: false, documents: { ...docs, submittedAt: new Date().toLocaleString('pt-BR') } }
      : d));
    setOnline(false);
  }

  function setOnlineSync(v: boolean) {
    setOnline(v);
    setDrivers((ds) => ds.map((d) => (d.id === 'carlos' ? { ...d, online: v && d.status === 'approved' } : d)));
  }

  function driverAction(action: 'accept' | 'decline' | 'arrived' | 'start' | 'finish') {
    if (!ride) return;
    if (action === 'decline') { setLedgerStatus(ride.id, 'cancelled', { payoutStatus: 'none' }); setRide(null); return; }
    if (action === 'accept') {
      setRide({ ...ride, status: 'accepted', pin: ride.pin || generatePin(), pinVerified: false });
      setLedgerStatus(ride.id, 'accepted');
      beep(2);
    }
    if (action === 'arrived') { setRide({ ...ride, status: 'arrived' }); setLedgerStatus(ride.id, 'arrived'); }
    if (action === 'start') {
      if (!ride.pinVerified) return;
      setRide({ ...ride, status: 'in_progress' }); setLedgerStatus(ride.id, 'in_progress');
    }
    if (action === 'finish') {
      const payout: PayoutStatus = ride.paymentMethod === 'cash' ? 'cash' : 'pending';
      setRide({ ...ride, status: 'completed', payoutStatus: payout });
      setLedgerStatus(ride.id, 'completed', { payoutStatus: payout });
      const split = splitFare(ride.price, pricing, ride.categoryId);
      setEarnings((e) => Math.round((e + split.driverNet) * 100) / 100);
      setWallet((w) => ({
        ...w,
        available: Math.round((w.available + split.driverNet) * 100) / 100,
        commissionTotal: Math.round((w.commissionTotal + split.commission) * 100) / 100,
      }));
      setDriverTrips((n) => n + 1);
    }
  }

  function verifyPin(typed: string): boolean {
    if (!ride || !pinMatches(ride.pin, typed)) return false;
    setRide({ ...ride, pinVerified: true });
    return true;
  }

  function finishRating() {
    if (!ride) return;
    setHistory((h) => [{
      id: ride.id, from: ride.from.name, to: ride.to.name, category: ride.category,
      price: ride.price, rating: stars || 5, date: new Date().toLocaleString('pt-BR'),
    }, ...h]);
    setRide(null); setStars(0); setMode('passenger');
  }

  return (
    <View style={s.root}>
      <StatusBar style="light" />
      {mode !== 'admin' && (
        <View style={s.mapWrap}>
          <MapView from={activeFrom} to={activeTo} route={route} car={carPos} />
        </View>
      )}

      {/* Cabeçalho preto + seletor de perfil */}
      <View style={[s.header, mode === 'admin' && s.headerAdmin]}>
        <Text style={s.logo}>Rydo</Text>
        <View style={s.selector}>
          <TouchableOpacity style={[s.selBtn, mode === 'passenger' && s.selOn]} onPress={() => setMode('passenger')}>
            <User size={16} color={mode === 'passenger' ? '#0F172A' : '#FFFFFF'} />
            <Text style={[s.selTxt, mode === 'passenger' && s.selTxtOn]}>Passageiro</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.selBtn, mode === 'driver' && s.selOn]} onPress={() => setMode('driver')}>
            <Car size={16} color={mode === 'driver' ? '#0F172A' : '#FFFFFF'} />
            <Text style={[s.selTxt, mode === 'driver' && s.selTxtOn]}>Motorista</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.selBtn, mode === 'admin' && s.selOn]} onPress={() => setMode('admin')}>
            <ShieldCheck size={16} color={mode === 'admin' ? '#0F172A' : '#FFFFFF'} />
            <Text style={[s.selTxt, mode === 'admin' && s.selTxtOn]}>Admin</Text>
          </TouchableOpacity>
        </View>
      </View>

      {mode === 'admin' ? (
        <View style={s.adminWrap}>
          <Admin pricing={pricing} onPricing={setPricing} drivers={drivers} onDrivers={setDrivers} rides={ledger} />
        </View>
      ) : (
      <View style={s.sheet}>
        <View style={s.handle} />
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {mode === 'passenger' ? (
            <Passenger
              from={from} to={to} setFrom={setFrom} setTo={setTo}
              cat={activeCat} setCat={setCat} categories={categories} km={km} minutes={minutes}
              payMethod={payMethod} setPayMethod={setPayMethod}
              savedCard={savedCard} setSavedCard={setSavedCard} ride={ride}
              pricing={pricing}
              onRequest={requestRide} onCancel={cancelRide}
              stars={stars} setStars={setStars} onFinishRating={finishRating}
              history={history} onGps={useMyLocation} gpsMsg={gpsMsg}
              goDriver={() => setMode('driver')}
              messages={messages.filter((m) => m.rideId === ride?.id)}
              onSendMessage={(text: string) => sendMessage('passenger', text)}
              onReadChat={() => markChatRead('passenger')}
              onSos={() => registerSos('passenger')}
            />
          ) : (
            <Driver
              online={online} setOnline={setOnlineSync} pricing={pricing}
              earnings={earnings} trips={driverTrips}
              ride={ride} onAction={driverAction} onVerifyPin={verifyPin}
              wallet={wallet} onWithdraw={withdraw}
              driverRecord={drivers.find((d) => d.id === 'carlos')}
              onSubmitKyc={submitKyc}
              messages={messages.filter((m) => m.rideId === ride?.id)}
              onSendMessage={(text: string) => sendMessage('driver', text)}
              onReadChat={() => markChatRead('driver')}
              onSos={() => registerSos('driver')}
            />
          )}
          <Text style={s.footer}>
            Rydo — protótipo de Iran Vilacas para testes. Mapa © OpenStreetMap/CARTO, rota OSRM.
            Corridas e pagamentos são simulados; nenhuma cobrança real acontece aqui.
            {supabaseConfigured ? ' Supabase conectado.' : ''}
          </Text>
        </ScrollView>
      </View>
      )}
    </View>
  );
}

// ---------------- Componentes compartilhados ----------------
function PixQr({ payload }: { payload: string }) {
  // QR SIMULADO desenhado localmente (não é cobrável). O QR real virá do
  // gateway de pagamento via backend.
  const cells = useMemo(() => {
    let seed = 0;
    for (const ch of payload) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const rnd = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 4294967296; };
    return Array.from({ length: 21 * 21 }, (_, i) => {
      const x = i % 21; const y = Math.floor(i / 21);
      const finder = (x < 7 && y < 7) || (x > 13 && y < 7) || (x < 7 && y > 13);
      if (finder) {
        const fx = x > 13 ? x - 14 : x; const fy = y > 13 ? y - 14 : y;
        return fx === 0 || fx === 6 || fy === 0 || fy === 6 || (fx >= 2 && fx <= 4 && fy >= 2 && fy <= 4);
      }
      return rnd() > 0.52;
    });
  }, [payload]);
  return (
    <View style={s.qrBox}>
      {cells.map((on, i) => (
        <View key={i} style={[s.qrCell, on && s.qrOn]} />
      ))}
    </View>
  );
}

function ChatPanel(p: any) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const me: 'passenger' | 'driver' = p.me;
  const unread = (p.messages as ChatMessage[]).filter(
    (m) => m.from !== me && !(me === 'passenger' ? m.readByPassenger : m.readByDriver),
  ).length;
  return (
    <View>
      <TouchableOpacity
        style={s.chatBtn}
        onPress={() => { setOpen(!open); if (!open) p.onReadChat(); }}
      >
        <MessageCircle size={18} color="#2563EB" />
        <Text style={s.chatBtnTxt}>Chat com {me === 'passenger' ? 'o motorista' : 'o passageiro'}</Text>
        {unread > 0 && <View style={s.badge}><Text style={s.badgeTxt}>{unread}</Text></View>}
      </TouchableOpacity>
      {unread > 0 && !open && <Text style={s.hint}>🔔 Você tem {unread} mensagem(ns) nova(s) no chat.</Text>}
      {open && (
        <View style={s.chatBox}>
          {(p.messages as ChatMessage[]).length === 0 && (
            <Text style={s.sub}>Sem mensagens ainda. Seu telefone não é exposto.</Text>
          )}
          {(p.messages as ChatMessage[]).map((m) => (
            <View key={m.id} style={[s.msg, m.from === me ? s.msgMine : s.msgTheirs]}>
              <Text style={m.from === me ? s.msgMineTxt : s.msgTxt}>{m.text}</Text>
              <Text style={[s.msgAt, m.from === me && { color: '#DBEAFE' }]}>{m.at}</Text>
            </View>
          ))}
          <View style={s.chips}>
            {QUICK_MESSAGES.map((q) => (
              <TouchableOpacity key={q} style={s.chip} onPress={() => p.onSendMessage(q)}>
                <Text style={s.chipTxt}>{q}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={s.chatInputRow}>
            <TextInput
              style={s.chatInput} value={text} onChangeText={setText}
              placeholder="Escreva uma mensagem..." placeholderTextColor="#94A3B8"
              onSubmitEditing={() => { p.onSendMessage(text); setText(''); }}
            />
            <TouchableOpacity style={s.sendBtn} onPress={() => { p.onSendMessage(text); setText(''); }}>
              <Text style={s.ctaTxt}>Enviar</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
}

function SosButton(p: any) {
  const [open, setOpen] = useState(false);
  const [registered, setRegistered] = useState(false);
  return (
    <View>
      <TouchableOpacity style={s.sosBtn} onPress={() => setOpen(true)}>
        <Siren size={16} color="#DC2626" />
        <Text style={s.sosTxt}>SOS · Emergência</Text>
      </TouchableOpacity>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={s.modalBack}>
          <View style={s.modalCard}>
            <Text style={s.title}>🆘 Emergência</Text>
            <Text style={s.sub}>
              Se você está em perigo, ligue agora para a emergência. O registro
              de ocorrência fica salvo no app (e irá para sos_alerts no Supabase).
            </Text>
            <TouchableOpacity style={[s.cta, { backgroundColor: '#DC2626' }]} onPress={() => Linking.openURL('tel:190')}>
              <Text style={s.ctaTxt}>Ligar 190 · Polícia</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.cta, s.ctaAlt]} onPress={() => Linking.openURL('tel:192')}>
              <Text style={s.ctaTxt}>Ligar 192 · SAMU</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={s.cta}
              onPress={() => { p.onSos(); setRegistered(true); }}
            >
              <Text style={s.ctaTxt}>{registered ? 'Ocorrência registrada ✓' : 'Registrar ocorrência no app'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.cancelBtn} onPress={() => setOpen(false)}>
              <Text style={s.cancelTxt}>Fechar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function ShareRide({ ride }: { ride: Ride }) {
  const [copied, setCopied] = useState(false);
  const summary =
    `Estou numa corrida Rydo 🚕\nMotorista: ${DRIVER.name} · ${DRIVER.car} · Placa ${DRIVER.plate}\n` +
    `De: ${ride.from.name}\nPara: ${ride.to.name}\nStatus: ${STATUS_LABEL[ride.status]}\n` +
    `Acompanhe: https://iranvilacas.github.io/rydo-corridas/?corrida=${ride.id}`;
  return (
    <View style={s.shareBox}>
      <Text style={s.cardTitle}>Compartilhar corrida</Text>
      <Text style={s.sub} selectable>{summary}</Text>
      <TouchableOpacity
        style={s.shareBtn}
        onPress={async () => setCopied(await copyText(summary))}
      >
        <Share2 size={16} color="#FFFFFF" />
        <Text style={s.ctaTxt}>{copied ? 'Copiado ✓ Cole no WhatsApp' : 'Copiar resumo para contato de confiança'}</Text>
      </TouchableOpacity>
    </View>
  );
}

// ---------------- Passageiro ----------------
function Passenger(p: any) {
  const ride: Ride | null = p.ride;
  const [cancelWarn, setCancelWarn] = useState(false);
  const [pixCopied, setPixCopied] = useState(false);
  const price = priceFor(p.km, p.cat, p.minutes);
  const pixPayload = simulatedPixPayload('preview', price);

  if (ride && ride.status === 'completed') {
    return (
      <View>
        <Text style={s.title}>🏁 Você chegou!</Text>
        <Text style={s.sub}>{ride.from.name} → {ride.to.name}</Text>
        <Text style={s.price}>{formatBRL(ride.price)} · {ride.pay} (simulado)</Text>
        <Text style={s.h}>Avalie {DRIVER.name}</Text>
        <View style={s.starsRow}>
          {[1, 2, 3, 4, 5].map((n) => (
            <TouchableOpacity key={n} onPress={() => p.setStars(n)}>
              <Star size={36} color="#2563EB" fill={n <= p.stars ? '#2563EB' : 'none'} />
            </TouchableOpacity>
          ))}
        </View>
        <TouchableOpacity style={s.cta} onPress={p.onFinishRating}>
          <Text style={s.ctaTxt}>Concluir</Text>
        </TouchableOpacity>
      </View>
    );
  }
  if (ride) {
    const fee = p.pricing.cancellationFee ?? 0;
    return (
      <View>
        <Text style={s.title}>{STATUS_LABEL[ride.status]}</Text>
        {ride.status === 'searching' ? (
          <>
            <Text style={s.sub}>{ride.from.name} → {ride.to.name} · {ride.km} km · ~{ride.minutes} min · {formatBRL(ride.price)}</Text>
            <Text style={s.hint}>Para testar o fluxo completo, toque em “Motorista” no topo e aceite a corrida.</Text>
            <TouchableOpacity style={[s.cta, s.ctaAlt]} onPress={p.goDriver}>
              <Text style={s.ctaTxt}>Ir para Modo Motorista</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <View style={s.driverCard}>
              <Image source={{ uri: DRIVER.photo }} style={s.avatar} />
              <View style={{ flex: 1 }}>
                <Text style={s.cardTitle}>{DRIVER.name} · ⭐ {DRIVER.rating}</Text>
                <Text style={s.sub}>{DRIVER.car}</Text>
                <Text style={s.sub}>{DRIVER.trips.toLocaleString('pt-BR')} corridas</Text>
              </View>
              <View style={s.plate}><Text style={s.plateTxt}>{DRIVER.plate}</Text></View>
            </View>
            {(ride.status === 'accepted' || ride.status === 'arrived') && ride.pin && (
              <View style={s.pinBox}>
                <Text style={s.pinLabel}>🔐 PIN de embarque — informe ao motorista</Text>
                <Text style={s.pinCode}>{ride.pin}</Text>
                <Text style={s.sub}>{ride.pinVerified ? 'PIN confirmado ✓ Boa viagem!' : 'Ele precisa confirmar esse código antes de iniciar.'}</Text>
              </View>
            )}
            <ChatPanel me="passenger" messages={p.messages} onSendMessage={p.onSendMessage} onReadChat={p.onReadChat} />
            <ShareRide ride={ride} />
            <SosButton onSos={p.onSos} />
          </>
        )}
        <View style={s.progressTrack}>
          <View style={[s.progressFill, { width: `${{ searching: 15, accepted: 40, arrived: 60, in_progress: 85, completed: 100 }[ride.status]}%` }]} />
        </View>
        <Text style={s.sub}>{ride.category} · {formatBRL(ride.price)} · {ride.pay}</Text>
        {!cancelWarn ? (
          <TouchableOpacity
            style={s.cancelBtn}
            onPress={() => (ride.status === 'searching' ? p.onCancel(false) : setCancelWarn(true))}
          >
            <X size={16} color="#DC2626" /><Text style={s.cancelTxt}>Cancelar corrida</Text>
          </TouchableOpacity>
        ) : (
          <View style={s.warnBox}>
            <Text style={s.cardTitle}>⚠️ Cancelar após o aceite?</Text>
            <Text style={s.sub}>
              O motorista já aceitou e está a caminho. Será cobrada uma taxa
              simbólica de {formatBRL(fee)} (configurável no Admin), repassada
              em parte ao motorista pelo deslocamento.
            </Text>
            <View style={s.rowBtns}>
              <TouchableOpacity style={[s.cta, { flex: 1, marginTop: 0, backgroundColor: '#DC2626' }]} onPress={() => p.onCancel(true)}>
                <Text style={s.ctaTxt}>Cancelar e pagar {formatBRL(fee)}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.declineBtn} onPress={() => setCancelWarn(false)}>
                <Text style={s.declineTxt}>Manter corrida</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    );
  }
  return (
    <View>
      <Text style={s.title}>Para onde você vai?</Text>
      <PlaceSearch label="Origem" value={p.from} onPick={p.setFrom} dot="#0F172A" />
      <PlaceSearch label="Destino" value={p.to} onPick={p.setTo} dot="#2563EB" />
      <TouchableOpacity style={s.gpsBtn} onPress={p.onGps}>
        <Navigation size={15} color="#2563EB" />
        <Text style={s.gpsTxt}>Usar minha localização atual</Text>
      </TouchableOpacity>
      {!!p.gpsMsg && <Text style={s.sub}>{p.gpsMsg}</Text>}
      <View style={s.routeInfo}>
        <Clock size={15} color="#2563EB" />
        <Text style={s.routeTxt}>{p.km} km · ~{p.minutes} min de viagem</Text>
      </View>
      {(p.categories || CATEGORIES).map((c: Category) => (
        <TouchableOpacity key={c.id} style={[s.card, p.cat.id === c.id && s.cardOn]} onPress={() => p.setCat(c)}>
          <View style={s.cardIcon}>
            {c.id === 'moto' ? <Bike size={24} color="#0F172A" /> : <Car size={24} color="#0F172A" />}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.cardTitle}>{c.name} · chega em ~{c.etaMin} min</Text>
            <Text style={s.sub}>{c.desc}</Text>
          </View>
          <Text style={s.price}>{formatBRL(priceFor(p.km, c, p.minutes))}</Text>
        </TouchableOpacity>
      ))}

      <Text style={s.h}>Pagamento</Text>
      <View style={s.chips}>
        {([
          ['pix', 'Pix', QrCode], ['card', 'Cartão', CreditCard], ['cash', 'Dinheiro', Banknote],
        ] as [PaymentMethod, string, any][]).map(([id, label, Icon]) => (
          <TouchableOpacity key={id} style={[s.chip, p.payMethod === id && s.chipOn]} onPress={() => p.setPayMethod(id)}>
            <Icon size={14} color={p.payMethod === id ? '#FFFFFF' : '#0F172A'} />
            <Text style={[s.chipTxt, p.payMethod === id && { color: '#FFFFFF' }]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {p.payMethod === 'pix' && (
        <View style={s.payBox}>
          <PixQr payload={pixPayload} />
          <View style={{ flex: 1 }}>
            <Text style={s.cardTitle}>Pix de {formatBRL(price)} (simulado)</Text>
            <Text style={s.sub} selectable numberOfLines={3}>{pixPayload}</Text>
            <TouchableOpacity style={s.copyBtn} onPress={async () => setPixCopied(await copyText(pixPayload))}>
              <Copy size={14} color="#2563EB" />
              <Text style={s.gpsTxt}>{pixCopied ? 'Código copiado ✓' : 'Copiar código Pix (copia e cola)'}</Text>
            </TouchableOpacity>
            <Text style={s.sub}>QR de demonstração — nenhuma cobrança real.</Text>
          </View>
        </View>
      )}
      {p.payMethod === 'card' && (
        <View style={s.payBoxCol}>
          <Text style={s.cardTitle}>Cartão salvo</Text>
          {SAVED_CARDS.map((card) => (
            <TouchableOpacity key={card} style={[s.card, p.savedCard === card && s.cardOn]} onPress={() => p.setSavedCard(card)}>
              <CreditCard size={20} color="#0F172A" />
              <Text style={[s.cardTitle, { flex: 1 }]}>{card}</Text>
              {p.savedCard === card && <Check size={18} color="#2563EB" />}
            </TouchableOpacity>
          ))}
          <Text style={s.sub}>Cobrança simulada ao finalizar a corrida.</Text>
        </View>
      )}
      {p.payMethod === 'cash' && (
        <Text style={s.hint}>💵 Pague {formatBRL(price)} em dinheiro direto ao motorista no fim da corrida.</Text>
      )}

      <TouchableOpacity style={s.cta} onPress={p.onRequest}>
        <Text style={s.ctaTxt}>Solicitar Corrida · {formatBRL(price)}</Text>
      </TouchableOpacity>
      {p.history.length > 0 && (
        <>
          <View style={s.histHead}><History size={16} color="#0F172A" /><Text style={s.h}>Histórico</Text></View>
          {p.history.map((h: HistoryItem) => (
            <View key={h.id} style={s.histCard}>
              <Text style={s.cardTitle}>{h.from} → {h.to}</Text>
              <Text style={s.sub}>{h.date} · {h.category} · ⭐ {h.rating} · {formatBRL(h.price)}</Text>
            </View>
          ))}
        </>
      )}
    </View>
  );
}

// Busca de endereço: Nominatim (grátis) com fallback para locais pré-cadastrados.
function PlaceSearch({ label, value, onPick, dot }: { label: string; value: Place; onPick: (p: Place) => void; dot: string }) {
  const [text, setText] = useState(value.name);
  const [suggestions, setSuggestions] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { setText(value.name); }, [value]);

  function onChange(t: string) {
    setText(t); setOpen(true);
    if (timer.current) clearTimeout(timer.current);
    const q = t.trim().toLowerCase();
    const local = PLACES.filter((pl) => pl.name.toLowerCase().includes(q));
    setSuggestions(local);
    if (t.trim().length < 3) return;
    timer.current = setTimeout(() => {
      fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=br&q=${encodeURIComponent(t)}`, {
        headers: { Accept: 'application/json' },
      })
        .then((r) => r.json())
        .then((j: any[]) => {
          if (Array.isArray(j) && j.length) {
            setSuggestions(j.map((r, i) => ({
              id: `nom-${r.place_id || i}`,
              name: String(r.display_name).split(',').slice(0, 3).join(','),
              lat: parseFloat(r.lat), lng: parseFloat(r.lon),
            })));
          }
        })
        .catch(() => {});
    }, 450);
  }

  return (
    <View style={{ zIndex: open ? 10 : 1 }}>
      <View style={s.searchRow}>
        <View style={[s.dot, { backgroundColor: dot }]} />
        <TextInput
          style={s.searchInput}
          value={text}
          onChangeText={onChange}
          onFocus={() => { setOpen(true); setSuggestions(PLACES); }}
          placeholder={label}
          placeholderTextColor="#94A3B8"
        />
        <MapPin size={16} color="#94A3B8" />
      </View>
      {open && suggestions.length > 0 && (
        <View style={s.suggBox}>
          {suggestions.slice(0, 6).map((pl) => (
            <TouchableOpacity key={pl.id} style={s.sugg} onPress={() => { onPick(pl); setText(pl.name); setOpen(false); }}>
              <MapPin size={14} color="#2563EB" />
              <Text style={s.suggTxt} numberOfLines={1}>{pl.name}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

// ---------------- Motorista ----------------
function Driver(p: any) {
  const ride: Ride | null = p.ride;
  const [showWallet, setShowWallet] = useState(false);
  const [showKyc, setShowKyc] = useState(false);
  const [pinTyped, setPinTyped] = useState('');
  const [pinError, setPinError] = useState('');
  const [docs, setDocs] = useState({ cnh: false, crlv: false, selfie: false });
  const [kycSent, setKycSent] = useState(false);
  const wallet: Wallet = p.wallet;
  const pending = ride && ride.status !== 'completed'
    ? splitFare(ride.price, p.pricing, ride.categoryId).driverNet : 0;
  const record = p.driverRecord;

  return (
    <View>
      <View style={s.driverPanel}>
        <View>
          <Text style={s.panelLabel}>Ganhos de hoje</Text>
          <Text style={s.panelValue}>{formatBRL(p.earnings)}</Text>
          <Text style={s.panelSub}>{p.trips} corrida(s) concluída(s)</Text>
        </View>
        <TouchableOpacity
          style={[s.powerBtn, p.online ? s.powerOn : s.powerOff]}
          onPress={() => p.setOnline(!p.online)}
        >
          <Power size={18} color="#FFFFFF" />
          <Text style={s.powerTxt}>{p.online ? 'Online' : 'Offline'}</Text>
        </TouchableOpacity>
      </View>

      <View style={s.rowBtns}>
        <TouchableOpacity style={[s.secondaryBtn, { flex: 1 }]} onPress={() => setShowWallet(!showWallet)}>
          <WalletIcon size={17} color="#2563EB" />
          <Text style={s.secondaryTxt}>Carteira · {formatBRL(wallet.available)}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.secondaryBtn, { flex: 1 }]} onPress={() => setShowKyc(!showKyc)}>
          <FileCheck2 size={17} color="#2563EB" />
          <Text style={s.secondaryTxt}>Cadastro / Documentos</Text>
        </TouchableOpacity>
      </View>

      {showWallet && (
        <View style={s.walletBox}>
          <Text style={s.cardTitle}>👛 Carteira do motorista</Text>
          <Text style={s.sub}>Saldo disponível para saque: <Text style={s.price}>{formatBRL(wallet.available)}</Text></Text>
          <Text style={s.sub}>Saldo pendente (corrida atual): {formatBRL(pending)}</Text>
          <Text style={s.sub}>Comissão já descontada pelo app: {formatBRL(wallet.commissionTotal)}</Text>
          <TouchableOpacity
            style={[s.cta, wallet.available <= 0 && { backgroundColor: '#94A3B8' }]}
            onPress={p.onWithdraw}
          >
            <Text style={s.ctaTxt}>Solicitar saque via Pix {wallet.available > 0 ? `· ${formatBRL(wallet.available)}` : ''}</Text>
          </TouchableOpacity>
          <Text style={s.sub}>Saque simulado — no real, o repasse sai pelo gateway após KYC aprovado.</Text>
          {wallet.withdrawals.length > 0 && <Text style={s.h}>Histórico de saques</Text>}
          {wallet.withdrawals.map((w) => (
            <Text key={w.id} style={s.sub}>✅ {formatBRL(w.amount)} via Pix · {w.at} · {w.status === 'paid' ? 'Pago' : 'Pendente'}</Text>
          ))}
        </View>
      )}

      {showKyc && (
        <View style={s.walletBox}>
          <Text style={s.cardTitle}>📄 Cadastro de motorista (KYC)</Text>
          <Text style={s.sub}>
            {DRIVER.name} · {DRIVER.car} · {DRIVER.plate}
            {record ? ` · Status: ${{ approved: 'Aprovado', pending: 'Pendente', blocked: 'Bloqueado', needs_review: 'Ajuste solicitado' }[record.status as string]}` : ''}
          </Text>
          {([
            ['cnh', 'CNH (frente e verso)'], ['crlv', 'CRLV do veículo'], ['selfie', 'Selfie de verificação'],
          ] as ['cnh' | 'crlv' | 'selfie', string][]).map(([key, label]) => (
            <TouchableOpacity
              key={key} style={[s.card, docs[key] && s.cardOn]}
              onPress={() => setDocs({ ...docs, [key]: !docs[key] })}
            >
              <FileCheck2 size={20} color={docs[key] ? '#2563EB' : '#94A3B8'} />
              <Text style={[s.cardTitle, { flex: 1 }]}>{label}</Text>
              <Text style={s.sub}>{docs[key] ? `${key}.jpg enviado ✓` : 'Toque para enviar (simulado)'}</Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            style={[s.cta, !(docs.cnh && docs.crlv && docs.selfie) && { backgroundColor: '#94A3B8' }]}
            onPress={() => {
              if (!(docs.cnh && docs.crlv && docs.selfie)) return;
              p.onSubmitKyc(docs); setKycSent(true);
            }}
          >
            <Text style={s.ctaTxt}>Enviar documentos para análise</Text>
          </TouchableOpacity>
          {kycSent && (
            <Text style={s.hint}>Documentos enviados ✓ Status: Pendente. Aprove no Modo Admin → Motoristas para voltar a ficar online.</Text>
          )}
        </View>
      )}

      {!p.online && <Text style={s.hint}>Você está offline. Toque em “Offline” para ficar online e receber solicitações.</Text>}
      {p.online && !ride && <Text style={s.hint}>🟢 Online — aguardando solicitações. Peça uma corrida no Modo Passageiro para testar.</Text>}

      {p.online && ride && ride.status === 'searching' && (
        <View style={s.offerCard}>
          <Text style={s.offerTitle}>🔔 Nova solicitação de corrida</Text>
          <Text style={s.offerPrice}>{formatBRL(splitFare(ride.price, p.pricing, ride.categoryId).driverNet)} <Text style={s.sub}>para você (de {formatBRL(ride.price)} · {PAYMENT_LABEL[ride.paymentMethod]})</Text></Text>
          <Text style={s.sub}>⚫ {ride.from.name}</Text>
          <Text style={s.sub}>🔵 {ride.to.name}</Text>
          <Text style={s.sub}>{ride.category} · {ride.km} km · ~{ride.minutes} min</Text>
          <View style={s.rowBtns}>
            <TouchableOpacity style={[s.cta, { flex: 1, marginTop: 0 }]} onPress={() => p.onAction('accept')}>
              <Text style={s.ctaTxt}>Aceitar</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.declineBtn} onPress={() => p.onAction('decline')}>
              <Text style={s.declineTxt}>Recusar</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {ride && ride.status !== 'searching' && ride.status !== 'completed' && (
        <View style={s.offerCard}>
          <Text style={s.offerTitle}>{STATUS_LABEL[ride.status]}</Text>
          <Text style={s.sub}>⚫ {ride.from.name}</Text>
          <Text style={s.sub}>🔵 {ride.to.name}</Text>
          <Text style={s.sub}>{ride.category} · {ride.km} km · {formatBRL(ride.price)} · {ride.pay}</Text>
          <ChatPanel me="driver" messages={p.messages} onSendMessage={p.onSendMessage} onReadChat={p.onReadChat} />
          <SosButton onSos={p.onSos} />
          {ride.status === 'accepted' && (
            <TouchableOpacity style={s.cta} onPress={() => p.onAction('arrived')}>
              <Text style={s.ctaTxt}>Cheguei ao local</Text>
            </TouchableOpacity>
          )}
          {ride.status === 'arrived' && !ride.pinVerified && (
            <View style={s.pinBox}>
              <Text style={s.pinLabel}>🔐 Confirme o PIN de embarque do passageiro</Text>
              <TextInput
                style={s.pinInput} value={pinTyped} onChangeText={(v) => { setPinTyped(v.replace(/\D/g, '').slice(0, 4)); setPinError(''); }}
                placeholder="0000" placeholderTextColor="#94A3B8" keyboardType="number-pad" maxLength={4}
              />
              {!!pinError && <Text style={s.pinError}>{pinError}</Text>}
              <TouchableOpacity
                style={s.cta}
                onPress={() => { if (!p.onVerifyPin(pinTyped)) setPinError('PIN incorreto — confira com o passageiro.'); }}
              >
                <Text style={s.ctaTxt}>Validar PIN</Text>
              </TouchableOpacity>
            </View>
          )}
          {ride.status === 'arrived' && ride.pinVerified && (
            <TouchableOpacity style={s.cta} onPress={() => p.onAction('start')}>
              <Text style={s.ctaTxt}>PIN confirmado ✓ Iniciar viagem</Text>
            </TouchableOpacity>
          )}
          {ride.status === 'in_progress' && (
            <TouchableOpacity style={s.cta} onPress={() => p.onAction('finish')}>
              <Text style={s.ctaTxt}>Finalizar corrida</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {ride && ride.status === 'completed' && (
        <View style={s.offerCard}>
          <Text style={s.offerTitle}>✅ Corrida finalizada</Text>
          <Text style={s.sub}>
            Você ganhou {formatBRL(splitFare(ride.price, p.pricing, ride.categoryId).driverNet)} — já caiu na carteira.
            O passageiro está avaliando a viagem.
          </Text>
        </View>
      )}
    </View>
  );
}

const BLUE = '#2563EB';
const BLACK = '#0F172A';

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F8FAFC' },
  mapWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  header: {
    position: 'absolute', top: 0, left: 0, right: 0,
    backgroundColor: BLACK, paddingTop: Platform.OS === 'web' ? 14 : 44,
    paddingBottom: 12, paddingHorizontal: 16,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    maxWidth: 720, width: '100%', alignSelf: 'center',
    borderBottomLeftRadius: 18, borderBottomRightRadius: 18,
  },
  logo: { color: '#FFFFFF', fontSize: 24, fontWeight: '900', letterSpacing: 0.5 },
  headerAdmin: { maxWidth: '100%' as any, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, position: 'relative' as any },
  adminWrap: { flex: 1 },
  selector: { flexDirection: 'row', backgroundColor: '#1E293B', borderRadius: 999, padding: 4, gap: 4 },
  selBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 8, paddingHorizontal: 11, borderRadius: 999 },
  selOn: { backgroundColor: '#FFFFFF' },
  selTxt: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  selTxtOn: { color: BLACK },
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    backgroundColor: '#FFFFFF', borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 18, paddingTop: 10, paddingBottom: 18,
    maxHeight: '68%', maxWidth: 720, width: '100%', alignSelf: 'center',
    shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 16, elevation: 12,
  },
  handle: { width: 44, height: 5, borderRadius: 3, backgroundColor: '#CBD5E1', alignSelf: 'center', marginBottom: 12 },
  title: { color: BLACK, fontSize: 20, fontWeight: '900', marginBottom: 10 },
  h: { color: BLACK, fontSize: 16, fontWeight: '800', marginTop: 14, marginBottom: 8 },
  sub: { color: '#64748B', fontSize: 13, marginTop: 3, lineHeight: 18 },
  hint: { color: '#475569', fontSize: 13, backgroundColor: '#EFF6FF', borderRadius: 12, padding: 12, marginTop: 10, lineHeight: 18 },
  searchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: '#F1F5F9', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 4, marginBottom: 8,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  searchInput: { flex: 1, color: BLACK, fontSize: 15, paddingVertical: 12, outlineStyle: 'none' as any },
  suggBox: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 14, marginBottom: 8, overflow: 'hidden' },
  sugg: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  suggTxt: { color: BLACK, fontSize: 14, flex: 1 },
  gpsBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 },
  gpsTxt: { color: BLUE, fontWeight: '700', fontSize: 13 },
  routeInfo: { flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 8 },
  routeTxt: { color: BLACK, fontWeight: '700', fontSize: 14 },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderWidth: 1.5, borderColor: '#E2E8F0', borderRadius: 16, padding: 14, marginBottom: 10, backgroundColor: '#FFFFFF',
  },
  cardOn: { borderColor: BLUE, backgroundColor: '#EFF6FF' },
  cardIcon: { width: 46, height: 46, borderRadius: 12, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  cardTitle: { color: BLACK, fontWeight: '800', fontSize: 15 },
  price: { color: BLACK, fontWeight: '900', fontSize: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, backgroundColor: '#F1F5F9',
  },
  chipOn: { backgroundColor: BLACK },
  chipTxt: { color: BLACK, fontSize: 13, fontWeight: '600' },
  cta: { backgroundColor: BLUE, borderRadius: 16, padding: 17, alignItems: 'center', marginTop: 14 },
  ctaAlt: { backgroundColor: BLACK },
  ctaTxt: { color: '#FFFFFF', fontWeight: '900', fontSize: 16 },
  cancelBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 14 },
  cancelTxt: { color: '#DC2626', fontWeight: '700' },
  driverCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 10 },
  avatar: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#E2E8F0' },
  plate: { backgroundColor: BLACK, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 10 },
  plateTxt: { color: '#FFFFFF', fontWeight: '900', letterSpacing: 1 },
  progressTrack: { height: 8, borderRadius: 999, backgroundColor: '#E2E8F0', marginVertical: 12, overflow: 'hidden' },
  progressFill: { height: 8, backgroundColor: BLUE, borderRadius: 999 },
  starsRow: { flexDirection: 'row', gap: 8, marginVertical: 8 },
  histHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  histCard: { borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 14, padding: 12, marginBottom: 8 },
  driverPanel: {
    backgroundColor: '#000000', borderRadius: 18, padding: 18,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  panelLabel: { color: '#94A3B8', fontSize: 12, fontWeight: '700', textTransform: 'uppercase' },
  panelValue: { color: '#FFFFFF', fontSize: 30, fontWeight: '900', marginTop: 2 },
  panelSub: { color: '#94A3B8', fontSize: 13, marginTop: 2 },
  powerBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 12, paddingHorizontal: 18, borderRadius: 999 },
  powerOn: { backgroundColor: '#16A34A' },
  powerOff: { backgroundColor: '#334155' },
  powerTxt: { color: '#FFFFFF', fontWeight: '900' },
  offerCard: {
    borderWidth: 2, borderColor: BLUE, backgroundColor: '#EFF6FF',
    borderRadius: 18, padding: 16, marginTop: 14,
  },
  offerTitle: { color: BLACK, fontSize: 17, fontWeight: '900' },
  offerPrice: { color: BLACK, fontSize: 24, fontWeight: '900', marginVertical: 6 },
  rowBtns: { flexDirection: 'row', gap: 10, marginTop: 14, alignItems: 'stretch' },
  declineBtn: { borderWidth: 1.5, borderColor: '#CBD5E1', borderRadius: 16, paddingHorizontal: 20, justifyContent: 'center', backgroundColor: '#FFFFFF' },
  declineTxt: { color: BLACK, fontWeight: '800' },

  payBox: { flexDirection: 'row', gap: 14, borderWidth: 1.5, borderColor: '#E2E8F0', borderRadius: 16, padding: 14, marginTop: 10, alignItems: 'center' },
  payBoxCol: { borderWidth: 1.5, borderColor: '#E2E8F0', borderRadius: 16, padding: 14, marginTop: 10 },
  qrBox: { width: 105, height: 105, flexDirection: 'row', flexWrap: 'wrap', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0', padding: 4 },
  qrCell: { width: 4.6, height: 4.6, backgroundColor: '#FFFFFF' },
  qrOn: { backgroundColor: '#0F172A' },
  copyBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8 },
  pinBox: { backgroundColor: '#EFF6FF', borderWidth: 1.5, borderColor: BLUE, borderRadius: 16, padding: 16, marginTop: 12, alignItems: 'center' },
  pinLabel: { color: BLACK, fontWeight: '800', fontSize: 14, textAlign: 'center' },
  pinCode: { color: BLACK, fontWeight: '900', fontSize: 42, letterSpacing: 8, marginVertical: 6 },
  pinInput: { backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: '#CBD5E1', borderRadius: 14, padding: 14, fontSize: 26, fontWeight: '900', letterSpacing: 8, textAlign: 'center', width: 190, marginTop: 12, color: BLACK, outlineStyle: 'none' as any },
  pinError: { color: '#DC2626', fontWeight: '700', marginTop: 8 },
  chatBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1.5, borderColor: BLUE, borderRadius: 14, padding: 13, marginTop: 12, backgroundColor: '#FFFFFF' },
  chatBtnTxt: { color: BLACK, fontWeight: '800', flex: 1 },
  badge: { backgroundColor: '#DC2626', borderRadius: 999, minWidth: 22, height: 22, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  badgeTxt: { color: '#FFFFFF', fontWeight: '900', fontSize: 12 },
  chatBox: { borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 16, padding: 12, marginTop: 10, backgroundColor: '#F8FAFC' },
  msg: { maxWidth: '82%', borderRadius: 14, padding: 10, marginBottom: 8 },
  msgMine: { backgroundColor: BLUE, alignSelf: 'flex-end' },
  msgTheirs: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0', alignSelf: 'flex-start' },
  msgTxt: { color: BLACK, fontSize: 14 },
  msgMineTxt: { color: '#FFFFFF', fontSize: 14 },
  msgAt: { color: '#94A3B8', fontSize: 10, marginTop: 3 },
  chatInputRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  chatInput: { flex: 1, backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: '#E2E8F0', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, color: BLACK, fontSize: 15, outlineStyle: 'none' as any },
  sendBtn: { backgroundColor: BLUE, borderRadius: 14, paddingHorizontal: 18, justifyContent: 'center' },
  sosBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderWidth: 1.5, borderColor: '#FECACA', backgroundColor: '#FEF2F2', borderRadius: 14, padding: 12, marginTop: 12 },
  sosTxt: { color: '#DC2626', fontWeight: '900' },
  modalBack: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: '#FFFFFF', borderRadius: 22, padding: 22, width: '100%', maxWidth: 460 },
  shareBox: { borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 16, padding: 14, marginTop: 12 },
  shareBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: BLACK, borderRadius: 14, padding: 14, marginTop: 10 },
  warnBox: { backgroundColor: '#FEF2F2', borderWidth: 1.5, borderColor: '#FECACA', borderRadius: 16, padding: 16, marginTop: 12 },
  secondaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderWidth: 1.5, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', borderRadius: 14, padding: 13 },
  secondaryTxt: { color: BLACK, fontWeight: '800', fontSize: 13 },
  walletBox: { borderWidth: 1.5, borderColor: '#E2E8F0', borderRadius: 16, padding: 16, marginTop: 12, backgroundColor: '#FFFFFF' },
  footer: { color: '#94A3B8', fontSize: 11, marginTop: 18, lineHeight: 16 },
});
