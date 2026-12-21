import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import {
  Bike, Car, Check, Clock, CreditCard, History, MapPin, Navigation, Power, ShieldCheck, Star, User, X,
} from 'lucide-react-native';
import MapView, { LatLng } from './src/MapView';
import {
  PLACES, CATEGORIES, DEFAULT_PRICING, DRIVER, categoriesWithPricing, estimate, priceFor,
  formatBRL, splitFare, Place, Category, PricingConfig,
} from './src/rides';
import Admin, { AdminDriver, LedgerRide, SEED_DRIVERS, SEED_RIDES } from './src/Admin';
import { supabase, supabaseConfigured } from './src/supabase';

type Mode = 'passenger' | 'driver' | 'admin';
type RideStatus = 'searching' | 'accepted' | 'arrived' | 'in_trip' | 'finished';
type Ride = {
  id: string; from: Place; to: Place; category: string; price: number;
  km: number; minutes: number; status: RideStatus; pay: string; createdAt: string;
};
type HistoryItem = { id: string; from: string; to: string; category: string; price: number; rating: number; date: string };
type Persisted = {
  ride: Ride | null; history: HistoryItem[]; earnings: number; driverTrips: number; online: boolean;
  pricing?: PricingConfig; drivers?: AdminDriver[]; ledger?: LedgerRide[];
};

const PAYMENTS = ['Pix', 'Cartão •••• 4242', 'Dinheiro'];
const STORE_KEY = 'rydo-state-v2';
const STATUS_LABEL: Record<RideStatus, string> = {
  searching: 'Procurando motorista...',
  accepted: 'Motorista a caminho — indo até você',
  arrived: 'Motorista chegou ao local de embarque',
  in_trip: 'Em viagem',
  finished: 'Corrida finalizada',
};

export default function App() {
  const [mode, setMode] = useState<Mode>('passenger');
  const [from, setFrom] = useState<Place>(PLACES[0]);
  const [to, setTo] = useState<Place>(PLACES[1]);
  const [cat, setCat] = useState<Category>(CATEGORIES[0]);
  const [pay, setPay] = useState(PAYMENTS[0]);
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
          setRide(p.ride); setHistory(p.history || []);
          setEarnings(p.earnings || 0); setDriverTrips(p.driverTrips || 0); setOnline(!!p.online);
          if (p.pricing) setPricing(p.pricing);
          if (p.drivers?.length) setDrivers(p.drivers);
          if (p.ledger?.length) setLedger(p.ledger);
        }
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (!loaded) return;
    const p: Persisted = { ride, history, earnings, driverTrips, online, pricing, drivers, ledger };
    AsyncStorage.setItem(STORE_KEY, JSON.stringify(p)).catch(() => {});
  }, [loaded, ride, history, earnings, driverTrips, online, pricing, drivers, ledger]);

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
    if (!ride || ride.status === 'searching' || ride.status === 'finished' || route.length < 2) {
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
    setRide({
      id, from, to, category: activeCat.name,
      price, km, minutes, status: 'searching', pay,
      createdAt: new Date().toISOString(),
    });
    setLedger((l) => [{
      id, passenger: 'Você (passageiro)', driver: DRIVER.name,
      from: from.name, to: to.name, category: activeCat.name,
      price, km, minutes, status: 'searching', date: new Date().toLocaleString('pt-BR'),
    }, ...l]);
    setStars(0);
  }

  function setLedgerStatus(id: string, status: LedgerRide['status']) {
    setLedger((l) => l.map((r) => (r.id === id ? { ...r, status } : r)));
  }

  function cancelRide() {
    if (ride) setLedgerStatus(ride.id, 'cancelled');
    setRide(null);
  }

  function setOnlineSync(v: boolean) {
    setOnline(v);
    setDrivers((ds) => ds.map((d) => (d.id === 'carlos' ? { ...d, online: v && d.status === 'approved' } : d)));
  }

  function driverAction(action: 'accept' | 'decline' | 'arrived' | 'start' | 'finish') {
    if (!ride) return;
    if (action === 'decline') { setLedgerStatus(ride.id, 'cancelled'); setRide(null); return; }
    if (action === 'accept') { setRide({ ...ride, status: 'accepted' }); setLedgerStatus(ride.id, 'accepted'); }
    if (action === 'arrived') { setRide({ ...ride, status: 'arrived' }); setLedgerStatus(ride.id, 'arrived'); }
    if (action === 'start') { setRide({ ...ride, status: 'in_trip' }); setLedgerStatus(ride.id, 'in_trip'); }
    if (action === 'finish') {
      setRide({ ...ride, status: 'finished' });
      setLedgerStatus(ride.id, 'finished');
      setEarnings((e) => Math.round((e + splitFare(ride.price, pricing).driverNet) * 100) / 100);
      setDriverTrips((n) => n + 1);
    }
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
              pay={pay} setPay={setPay} ride={ride}
              onRequest={requestRide} onCancel={cancelRide}
              stars={stars} setStars={setStars} onFinishRating={finishRating}
              history={history} onGps={useMyLocation} gpsMsg={gpsMsg}
              goDriver={() => setMode('driver')}
            />
          ) : (
            <Driver
              online={online} setOnline={setOnlineSync} pricing={pricing}
              earnings={earnings} trips={driverTrips}
              ride={ride} onAction={driverAction}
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

// ---------------- Passageiro ----------------
function Passenger(p: any) {
  const ride: Ride | null = p.ride;
  if (ride && ride.status === 'finished') {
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
          <View style={s.driverCard}>
            <Image source={{ uri: DRIVER.photo }} style={s.avatar} />
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>{DRIVER.name} · ⭐ {DRIVER.rating}</Text>
              <Text style={s.sub}>{DRIVER.car}</Text>
              <Text style={s.sub}>{DRIVER.trips.toLocaleString('pt-BR')} corridas</Text>
            </View>
            <View style={s.plate}><Text style={s.plateTxt}>{DRIVER.plate}</Text></View>
          </View>
        )}
        <View style={s.progressTrack}>
          <View style={[s.progressFill, { width: `${{ searching: 15, accepted: 40, arrived: 60, in_trip: 85, finished: 100 }[ride.status]}%` }]} />
        </View>
        <Text style={s.sub}>{ride.category} · {formatBRL(ride.price)} · {ride.pay}</Text>
        <TouchableOpacity style={s.cancelBtn} onPress={p.onCancel}>
          <X size={16} color="#DC2626" /><Text style={s.cancelTxt}>Cancelar corrida</Text>
        </TouchableOpacity>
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
      <View style={s.chips}>
        {PAYMENTS.map((pay: string) => (
          <TouchableOpacity key={pay} style={[s.chip, p.pay === pay && s.chipOn]} onPress={() => p.setPay(pay)}>
            <CreditCard size={13} color={p.pay === pay ? '#FFFFFF' : '#0F172A'} />
            <Text style={[s.chipTxt, p.pay === pay && { color: '#FFFFFF' }]}>{pay}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <TouchableOpacity style={s.cta} onPress={p.onRequest}>
        <Text style={s.ctaTxt}>Solicitar Corrida · {formatBRL(priceFor(p.km, p.cat, p.minutes))}</Text>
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

      {!p.online && <Text style={s.hint}>Você está offline. Toque em “Offline” para ficar online e receber solicitações.</Text>}
      {p.online && !ride && <Text style={s.hint}>🟢 Online — aguardando solicitações. Peça uma corrida no Modo Passageiro para testar.</Text>}

      {p.online && ride && ride.status === 'searching' && (
        <View style={s.offerCard}>
          <Text style={s.offerTitle}>🔔 Nova solicitação de corrida</Text>
          <Text style={s.offerPrice}>{formatBRL(splitFare(ride.price, p.pricing).driverNet)} <Text style={s.sub}>para você ({100 - p.pricing.commissionPct}% de {formatBRL(ride.price)})</Text></Text>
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

      {ride && ride.status !== 'searching' && ride.status !== 'finished' && (
        <View style={s.offerCard}>
          <Text style={s.offerTitle}>{STATUS_LABEL[ride.status]}</Text>
          <Text style={s.sub}>⚫ {ride.from.name}</Text>
          <Text style={s.sub}>🔵 {ride.to.name}</Text>
          <Text style={s.sub}>{ride.category} · {ride.km} km · {formatBRL(ride.price)}</Text>
          {ride.status === 'accepted' && (
            <TouchableOpacity style={s.cta} onPress={() => p.onAction('arrived')}>
              <Text style={s.ctaTxt}>Cheguei ao local</Text>
            </TouchableOpacity>
          )}
          {ride.status === 'arrived' && (
            <TouchableOpacity style={s.cta} onPress={() => p.onAction('start')}>
              <Text style={s.ctaTxt}>Iniciar viagem</Text>
            </TouchableOpacity>
          )}
          {ride.status === 'in_trip' && (
            <TouchableOpacity style={s.cta} onPress={() => p.onAction('finish')}>
              <Text style={s.ctaTxt}>Finalizar corrida</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {ride && ride.status === 'finished' && (
        <View style={s.offerCard}>
          <Text style={s.offerTitle}><Check size={18} color="#2563EB" /> Corrida finalizada</Text>
          <Text style={s.sub}>Você ganhou {formatBRL(splitFare(ride.price, p.pricing).driverNet)}. O passageiro está avaliando a viagem.</Text>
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
  footer: { color: '#94A3B8', fontSize: 11, marginTop: 18, lineHeight: 16 },
});
