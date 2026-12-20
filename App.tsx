import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as Location from 'expo-location';
import { supabase, supabaseConfigured } from './src/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { PLACES, CATEGORIES, DRIVERS, estimate, formatBRL, Place, Category } from './src/rides';

type Stage = 'home' | 'searching' | 'accepted' | 'arriving' | 'trip' | 'done';
type Ride = { id: string; from: string; to: string; cat: string; price: number; driver: string; rating: number; date: string; pay: string };

const PAYMENTS = ['Pix (simulado)', 'Cartão •••• 4242 (simulado)', 'Dinheiro'];

export default function App() {
  const [mode, setMode] = useState<'passenger' | 'driver'>('passenger');
  const [from, setFrom] = useState<Place>(PLACES[0]);
  const [to, setTo] = useState<Place>(PLACES[1]);
  const [cat, setCat] = useState<Category>(CATEGORIES[0]);
  const [pay, setPay] = useState(PAYMENTS[0]);
  const [stage, setStage] = useState<Stage>('home');
  const [progress, setProgress] = useState(0);
  const [driver, setDriver] = useState(DRIVERS[0]);
  const [history, setHistory] = useState<Ride[]>([]);
  const [stars, setStars] = useState(0);
  const [online, setOnline] = useState(false);
  const [earnings, setEarnings] = useState(0);
  const [driverTrips, setDriverTrips] = useState(0);
  const [offer, setOffer] = useState<null | { from: Place; to: Place; price: number }>(null);
  const [gps, setGps] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [authMsg, setAuthMsg] = useState('');
  const [driverForm, setDriverForm] = useState({ name: '', cnh: '', category: 'B', model: '', plate: '', year: '' });
  const [driverMsg, setDriverMsg] = useState('');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const est = useMemo(() => estimate(from, to, cat), [from, to, cat]);

  useEffect(() => {
    AsyncStorage.getItem('rydo-history').then((v) => { if (v) setHistory(JSON.parse(v)); }).catch(() => {});
  }, []);

  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  function runStage(next: Stage, ms: number, after?: () => void) {
    setStage(next); setProgress(0);
    if (timer.current) clearInterval(timer.current);
    const start = Date.now();
    timer.current = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / ms);
      setProgress(p);
      if (p >= 1) { if (timer.current) clearInterval(timer.current); if (after) after(); }
    }, 100);
  }

  function request() {
    setDriver(DRIVERS[Math.floor(Math.random() * DRIVERS.length)]);
    runStage('searching', 2500, () =>
      runStage('accepted', 1500, () =>
        runStage('arriving', 5000, () =>
          runStage('trip', 7000, () => setStage('done')))));
  }

  function cancel() {
    if (timer.current) clearInterval(timer.current);
    setStage('home'); setProgress(0);
  }

  async function finish() {
    const ride: Ride = {
      id: String(Date.now()), from: from.name, to: to.name, cat: cat.name,
      price: est.price, driver: driver.name, rating: stars || 5,
      date: new Date().toLocaleString('pt-BR'), pay,
    };
    const next = [ride, ...history];
    setHistory(next);
    try { await AsyncStorage.setItem('rydo-history', JSON.stringify(next)); } catch {}
    setStars(0); setStage('home'); setProgress(0);
  }

  function toggleOnline() {
    const next = !online;
    setOnline(next);
    if (next) {
      const f = PLACES[Math.floor(Math.random() * 6)];
      const t = PLACES[1 + Math.floor(Math.random() * 8)];
      setOffer({ from: f, to: t, price: estimate(f, t, CATEGORIES[0]).price });
    } else setOffer(null);
  }

  function acceptOffer() {
    if (!offer) return;
    setEarnings((e) => Math.round((e + offer.price * 0.8) * 100) / 100);
    setDriverTrips((n) => n + 1);
    setOffer(null);
    setTimeout(() => {
      const f = PLACES[Math.floor(Math.random() * 6)];
      const t = PLACES[1 + Math.floor(Math.random() * 8)];
      setOffer({ from: f, to: t, price: estimate(f, t, CATEGORIES[0]).price });
    }, 3000);
  }

  async function useMyLocation() {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') { setGps('Permissão de localização negada.'); return; }
      const pos = await Location.getCurrentPositionAsync({});
      setGps(`📍 Sua posição real: ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`);
    } catch { setGps('Não foi possível obter a localização neste aparelho/navegador.'); }
  }

  async function signUpOrIn(signUp: boolean) {
    if (!supabase) { setAuthMsg('Supabase não configurado: preencha o .env (veja .env.example) e rode supabase/schema.sql.'); return; }
    const fn = signUp ? supabase.auth.signUp.bind(supabase.auth) : supabase.auth.signInWithPassword.bind(supabase.auth);
    const { data, error } = await fn({ email: email.trim(), password });
    if (error) { setAuthMsg(error.message); return; }
    setUserEmail(data.user?.email || email.trim());
    setAuthMsg(signUp ? 'Conta criada. Confirme o e-mail se o Supabase pedir.' : 'Login feito ✅');
  }

  async function registerDriver() {
    if (!supabase) { setDriverMsg('Supabase não configurado: cadastro real de motorista exige o .env + schema.sql.'); return; }
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setDriverMsg('Faça login primeiro (seção Conta).'); return; }
    await supabase.from('profiles').upsert({ id: auth.user.id, full_name: driverForm.name, role: 'driver' });
    const { error } = await supabase.from('drivers').upsert({
      id: auth.user.id, cnh_number: driverForm.cnh, cnh_category: driverForm.category,
      cnh_expires: '2030-01-01', vehicle_model: driverForm.model,
      vehicle_plate: driverForm.plate.toUpperCase(), vehicle_year: Number(driverForm.year) || 2020,
      status: 'pending',
    });
    setDriverMsg(error ? error.message : 'Cadastro enviado ✅ Status: aguardando aprovação manual e verificação de documentos/antecedentes.');
  }

  const carX = stage === 'trip' ? from.x + (to.x - from.x) * progress : stage === 'arriving' || stage === 'accepted' ? from.x - 18 + 18 * progress : from.x;
  const carY = stage === 'trip' ? from.y + (to.y - from.y) * progress : from.y - 10 + 10 * progress;

  return (
    <ScrollView style={s.root} contentContainerStyle={s.content}>
      <StatusBar style="light" />
      <Text style={s.logo}>🚕 Rydo</Text>
      <Text style={s.sub}>Corridas em Rio das Ostras e região — protótipo</Text>

      <View style={s.toggle}>
        <TouchableOpacity style={[s.toggleBtn, mode === 'passenger' && s.toggleOn]} onPress={() => setMode('passenger')}>
          <Text style={s.toggleTxt}>Passageiro</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.toggleBtn, mode === 'driver' && s.toggleOn]} onPress={() => setMode('driver')}>
          <Text style={s.toggleTxt}>Motorista</Text>
        </TouchableOpacity>
      </View>

      {mode === 'passenger' ? (
        <>
          <View style={s.map}>
            {PLACES.map((p) => (
              <View key={p.id} style={[s.pin, { left: `${p.x}%`, top: `${p.y}%` }]}>
                <Text style={{ fontSize: 10 }}>{p.id === from.id ? '🟢' : p.id === to.id ? '🔴' : '·'}</Text>
              </View>
            ))}
            {(stage === 'arriving' || stage === 'trip' || stage === 'accepted') && (
              <Text style={[s.car, { left: `${carX}%`, top: `${carY}%` }]}>🚗</Text>
            )}
            <Text style={s.mapLabel}>Mapa ilustrativo (simulado)</Text>
          </View>

          {stage === 'home' && (
            <>
              <Text style={s.h}>De onde você sai?</Text>
              <View style={s.chips}>
                {PLACES.map((p) => (
                  <TouchableOpacity key={p.id} style={[s.chip, from.id === p.id && s.chipOn]} onPress={() => setFrom(p)}>
                    <Text style={s.chipTxt}>{p.name}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={s.h}>Para onde vai?</Text>
              <View style={s.chips}>
                {PLACES.filter((p) => p.id !== from.id).map((p) => (
                  <TouchableOpacity key={p.id} style={[s.chip, to.id === p.id && s.chipOn]} onPress={() => setTo(p)}>
                    <Text style={s.chipTxt}>{p.name}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={s.h}>Categoria</Text>
              {CATEGORIES.map((c) => {
                const e = estimate(from, to, c);
                return (
                  <TouchableOpacity key={c.id} style={[s.card, cat.id === c.id && s.cardOn]} onPress={() => setCat(c)}>
                    <Text style={s.cardTitle}>{c.icon} {c.name} · chega em ~{c.etaMin} min</Text>
                    <Text style={s.cardSub}>{c.desc}</Text>
                    <Text style={s.price}>{formatBRL(e.price)} · {e.km} km · ~{e.minutes} min de viagem</Text>
                  </TouchableOpacity>
                );
              })}
              <Text style={s.h}>Pagamento</Text>
              <View style={s.chips}>
                {PAYMENTS.map((p) => (
                  <TouchableOpacity key={p} style={[s.chip, pay === p && s.chipOn]} onPress={() => setPay(p)}>
                    <Text style={s.chipTxt}>{p}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity style={s.cta} onPress={request}>
                <Text style={s.ctaTxt}>Chamar {cat.name} · {formatBRL(est.price)}</Text>
              </TouchableOpacity>
            </>
          )}

          {stage !== 'home' && stage !== 'done' && (
            <View style={s.card}>
              <Text style={s.cardTitle}>
                {stage === 'searching' && '🔎 Procurando motorista perto de você…'}
                {stage === 'accepted' && `✅ ${driver.name} aceitou sua corrida!`}
                {stage === 'arriving' && `🚗 ${driver.name} está a caminho do embarque…`}
                {stage === 'trip' && `🛣️ A caminho de ${to.name}…`}
              </Text>
              {(stage === 'accepted' || stage === 'arriving' || stage === 'trip') && (
                <Text style={s.cardSub}>{driver.car} · placa {driver.plate} · ⭐ {driver.rating} · {driver.trips} corridas</Text>
              )}
              <View style={s.bar}><View style={[s.barFill, { width: `${Math.round(progress * 100)}%` }]} /></View>
              <Text style={s.cardSub}>{from.name} → {to.name} · {formatBRL(est.price)} · {pay}</Text>
              <TouchableOpacity style={s.cancel} onPress={cancel}><Text style={s.cancelTxt}>Cancelar corrida</Text></TouchableOpacity>
            </View>
          )}

          {stage === 'done' && (
            <View style={s.card}>
              <Text style={s.cardTitle}>🏁 Você chegou!</Text>
              <Text style={s.cardSub}>{from.name} → {to.name} · {formatBRL(est.price)} pago via {pay}</Text>
              <Text style={s.h}>Avalie {driver.name}</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <TouchableOpacity key={n} onPress={() => setStars(n)}>
                    <Text style={{ fontSize: 34 }}>{n <= stars ? '⭐' : '☆'}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity style={s.cta} onPress={finish}><Text style={s.ctaTxt}>Concluir</Text></TouchableOpacity>
            </View>
          )}

          {history.length > 0 && (
            <>
              <Text style={s.h}>Histórico</Text>
              {history.map((r) => (
                <View key={r.id} style={s.card}>
                  <Text style={s.cardTitle}>{r.from} → {r.to}</Text>
                  <Text style={s.cardSub}>{r.date} · {r.cat} · {r.driver} · ⭐ {r.rating} · {formatBRL(r.price)} · {r.pay}</Text>
                </View>
              ))}
            </>
          )}
        </>
      ) : (
        <>
          <View style={s.card}>
            <Text style={s.cardTitle}>{online ? '🟢 Você está online' : '⚪ Você está offline'}</Text>
            <Text style={s.cardSub}>Ganhos hoje (simulado): {formatBRL(earnings)} · {driverTrips} corrida(s)</Text>
            <TouchableOpacity style={s.cta} onPress={toggleOnline}>
              <Text style={s.ctaTxt}>{online ? 'Ficar offline' : 'Ficar online e receber corridas'}</Text>
            </TouchableOpacity>
          </View>
          {online && offer && (
            <View style={s.card}>
              <Text style={s.cardTitle}>🔔 Nova corrida!</Text>
              <Text style={s.cardSub}>{offer.from.name} → {offer.to.name}</Text>
              <Text style={s.price}>Você recebe ~{formatBRL(offer.price * 0.8)} (80% de {formatBRL(offer.price)})</Text>
              <TouchableOpacity style={s.cta} onPress={acceptOffer}><Text style={s.ctaTxt}>Aceitar corrida</Text></TouchableOpacity>
              <TouchableOpacity style={s.cancel} onPress={() => setOffer(null)}><Text style={s.cancelTxt}>Recusar</Text></TouchableOpacity>
            </View>
          )}
          {online && !offer && <Text style={s.cardSub}>Aguardando chamadas na sua região…</Text>}
        </>
      )}

      <Text style={s.h}>📍 Localização real</Text>
      <TouchableOpacity style={s.cta} onPress={useMyLocation}><Text style={s.ctaTxt}>Usar minha localização (GPS)</Text></TouchableOpacity>
      {!!gps && <Text style={s.cardSub}>{gps}</Text>}

      <Text style={s.h}>👤 Conta {supabaseConfigured ? '(Supabase conectado)' : '(modo demonstração)'}</Text>
      {!!userEmail && <Text style={s.cardSub}>Logado como {userEmail}</Text>}
      <TextInput style={s.input} placeholder="E-mail" placeholderTextColor="#62798F" autoCapitalize="none" value={email} onChangeText={setEmail} />
      <TextInput style={s.input} placeholder="Senha" placeholderTextColor="#62798F" secureTextEntry value={password} onChangeText={setPassword} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TouchableOpacity style={[s.cta, { flex: 1 }]} onPress={() => signUpOrIn(false)}><Text style={s.ctaTxt}>Entrar</Text></TouchableOpacity>
        <TouchableOpacity style={[s.cta, { flex: 1, backgroundColor: '#2ECC71' }]} onPress={() => signUpOrIn(true)}><Text style={s.ctaTxt}>Criar conta</Text></TouchableOpacity>
      </View>
      {!!authMsg && <Text style={s.cardSub}>{authMsg}</Text>}

      <Text style={s.h}>🧾 Cadastro de motorista</Text>
      <Text style={s.cardSub}>Envie os dados; a aprovação é manual, após conferir CNH, veículo e antecedentes. Foto da CNH vai para o bucket privado driver-documents do Supabase.</Text>
      {([['name', 'Nome completo'], ['cnh', 'Número da CNH'], ['category', 'Categoria (B, AB…)'], ['model', 'Modelo do veículo'], ['plate', 'Placa'], ['year', 'Ano do veículo']] as const).map(([k, label]) => (
        <TextInput key={k} style={s.input} placeholder={label} placeholderTextColor="#62798F"
          value={driverForm[k]} onChangeText={(v) => setDriverForm({ ...driverForm, [k]: v })} />
      ))}
      <TouchableOpacity style={s.cta} onPress={registerDriver}><Text style={s.ctaTxt}>Enviar cadastro para aprovação</Text></TouchableOpacity>
      {!!driverMsg && <Text style={s.cardSub}>{driverMsg}</Text>}

      <Text style={s.footer}>
        Protótipo original de Iran Vilacas. Motoristas, mapa, preços e pagamentos são simulados — nenhuma corrida ou cobrança real acontece aqui.
      </Text>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B1220' },
  content: { padding: 18, paddingBottom: 40, maxWidth: 640, width: '100%', alignSelf: 'center' },
  logo: { color: '#FFD23F', fontSize: 34, fontWeight: '900' },
  sub: { color: '#9FB3C8', marginBottom: 14 },
  toggle: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  toggleBtn: { flex: 1, padding: 12, borderRadius: 12, backgroundColor: '#16233A', alignItems: 'center' },
  toggleOn: { backgroundColor: '#FFD23F' },
  toggleTxt: { color: '#0B1220', fontWeight: '800' },
  map: { height: 220, borderRadius: 16, backgroundColor: '#12263F', marginBottom: 14, position: 'relative', overflow: 'hidden' },
  pin: { position: 'absolute', marginLeft: -6, marginTop: -6 },
  car: { position: 'absolute', fontSize: 26, marginLeft: -13, marginTop: -13 },
  mapLabel: { position: 'absolute', bottom: 8, left: 10, color: '#7E97B3', fontSize: 11 },
  h: { color: '#FFFFFF', fontSize: 17, fontWeight: '800', marginTop: 14, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, backgroundColor: '#16233A' },
  chipOn: { backgroundColor: '#1E7A46' },
  chipTxt: { color: '#E8F1FA', fontSize: 13 },
  card: { backgroundColor: '#16233A', borderRadius: 14, padding: 14, marginBottom: 10 },
  cardOn: { borderWidth: 2, borderColor: '#FFD23F' },
  cardTitle: { color: '#FFFFFF', fontWeight: '800', fontSize: 16 },
  cardSub: { color: '#9FB3C8', marginTop: 4 },
  price: { color: '#FFD23F', fontWeight: '800', marginTop: 6 },
  cta: { backgroundColor: '#FFD23F', borderRadius: 14, padding: 16, alignItems: 'center', marginTop: 14 },
  ctaTxt: { color: '#0B1220', fontWeight: '900', fontSize: 16 },
  cancel: { padding: 12, alignItems: 'center' },
  cancelTxt: { color: '#FF7A7A', fontWeight: '700' },
  bar: { height: 8, borderRadius: 999, backgroundColor: '#0B1220', marginVertical: 12, overflow: 'hidden' },
  barFill: { height: 8, backgroundColor: '#2ECC71' },
  footer: { color: '#62798F', fontSize: 12, marginTop: 22, lineHeight: 17 },
  input: { backgroundColor: '#16233A', color: '#FFFFFF', borderRadius: 12, padding: 14, marginTop: 8 },
});
