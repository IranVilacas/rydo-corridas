-- Rydo — schema Supabase (Postgres + Auth + Realtime + Storage)
-- Schema enviado por Iran Vilacas, com RLS segura e bucket privado de
-- documentos. Rode no SQL Editor do SEU projeto Supabase (Dashboard >
-- SQL Editor > New query > colar tudo > Run). Depois copie a URL e a
-- chave publicável (anon/publishable) para o .env do app — nunca use a
-- chave service_role no aplicativo.
--
-- Categorias: basico / conforto / moto
-- Status da corrida: searching / accepted / arrived / in_progress /
--                    completed / cancelled
-- Pagamento: pix / card / cash · payment_status: pending / paid / refunded

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  phone text,
  role text not null default 'passenger'
    check (role in ('passenger','driver','admin')),
  avatar_url text,
  rating numeric(3,2) not null default 5.0,
  created_at timestamptz not null default now()
);

-- --------------------------------------------------------- pricing_settings
create table if not exists public.pricing_settings (
  id uuid primary key default gen_random_uuid(),
  category text not null unique check (category in ('basico','conforto','moto')),
  base_fare numeric(10,2) not null,
  price_per_km numeric(10,2) not null,
  price_per_min numeric(10,2) not null,
  commission_percent numeric(5,2) not null,
  cancellation_fee numeric(10,2) not null default 5.00,
  updated_at timestamptz not null default now()
);

insert into public.pricing_settings
  (category, base_fare, price_per_km, price_per_min, commission_percent, cancellation_fee)
values
  ('basico',   4.50, 1.80, 0.25, 15, 5.00),
  ('conforto', 6.50, 2.40, 0.35, 15, 5.00),
  ('moto',     3.00, 1.10, 0.15, 12, 5.00)
on conflict (category) do nothing;

-- ----------------------------------------------------------------- drivers
create table if not exists public.drivers (
  id uuid primary key references public.profiles(id) on delete cascade,
  vehicle_model text,
  vehicle_plate text,
  vehicle_color text,
  category text not null default 'basico'
    check (category in ('basico','conforto','moto')),
  status text not null default 'pending'
    check (status in ('pending','approved','blocked','needs_review')),
  is_online boolean not null default false,
  current_lat double precision,
  current_lng double precision,
  location_updated_at timestamptz,
  cnh_url text,        -- caminho no bucket privado driver-documents
  crlv_url text,
  selfie_url text,
  wallet_balance numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------------- rides
create table if not exists public.rides (
  id uuid primary key default gen_random_uuid(),
  passenger_id uuid not null references public.profiles(id),
  driver_id uuid references public.drivers(id),
  category text not null default 'basico'
    check (category in ('basico','conforto','moto')),
  status text not null default 'searching'
    check (status in ('searching','accepted','arrived','in_progress','completed','cancelled')),
  origin_address text not null,
  origin_lat double precision not null,
  origin_lng double precision not null,
  dest_address text not null,
  dest_lat double precision not null,
  dest_lng double precision not null,
  distance_km numeric(8,2),
  duration_min int,
  total_price numeric(10,2),
  platform_fee numeric(10,2),
  driver_earnings numeric(10,2),
  payment_method text not null default 'pix'
    check (payment_method in ('pix','card','cash')),
  payment_status text not null default 'pending'
    check (payment_status in ('pending','paid','refunded')),
  boarding_pin text check (boarding_pin ~ '^[0-9]{4}$'),
  passenger_rating int check (passenger_rating between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- messages
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides(id) on delete cascade,
  sender_id uuid not null references public.profiles(id),
  content text not null check (char_length(content) between 1 and 1000),
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------- withdrawals
create table if not exists public.withdrawals (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id),
  amount numeric(12,2) not null check (amount > 0),
  pix_key text not null,
  status text not null default 'pending'
    check (status in ('pending','paid','rejected')),
  created_at timestamptz not null default now()
);

-- -------------------------------------------------------------- sos_alerts
create table if not exists public.sos_alerts (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid references public.rides(id) on delete set null,
  triggered_by uuid not null references public.profiles(id),
  lat double precision,
  lng double precision,
  status text not null default 'open' check (status in ('open','resolved')),
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------- índices
create index if not exists rides_status_idx on public.rides(status, created_at desc);
create index if not exists rides_passenger_idx on public.rides(passenger_id, created_at desc);
create index if not exists rides_driver_idx on public.rides(driver_id, created_at desc);
create index if not exists drivers_online_idx on public.drivers(is_online, status);
create index if not exists messages_ride_idx on public.messages(ride_id, created_at);
create index if not exists withdrawals_driver_idx on public.withdrawals(driver_id, created_at desc);
create index if not exists sos_alerts_status_idx on public.sos_alerts(status, created_at desc);

-- ------------------------------------------------------- função auxiliar RLS
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- ---------------------------------------------------------------------- RLS
alter table public.profiles enable row level security;
alter table public.pricing_settings enable row level security;
alter table public.drivers enable row level security;
alter table public.rides enable row level security;
alter table public.messages enable row level security;
alter table public.withdrawals enable row level security;
alter table public.sos_alerts enable row level security;

-- profiles: cada um vê/edita o próprio; admin vê todos. Ninguém muda o
-- próprio papel para admin pelo app (promoção só manual no painel/SQL).
drop policy if exists "perfil proprio" on public.profiles;
create policy "perfil proprio" on public.profiles
  for select using (auth.uid() = id or public.is_admin());
drop policy if exists "cria perfil proprio" on public.profiles;
create policy "cria perfil proprio" on public.profiles
  for insert with check (auth.uid() = id and role in ('passenger','driver'));
drop policy if exists "atualiza perfil proprio" on public.profiles;
create policy "atualiza perfil proprio" on public.profiles
  for update using (auth.uid() = id or public.is_admin())
  with check (
    public.is_admin()
    or (auth.uid() = id
        and role = (select role from public.profiles p where p.id = auth.uid()))
  );

-- pricing_settings: leitura pública (app precisa das tarifas);
-- escrita somente admin.
drop policy if exists "tarifas leitura publica" on public.pricing_settings;
create policy "tarifas leitura publica" on public.pricing_settings
  for select using (true);
drop policy if exists "tarifas somente admin" on public.pricing_settings;
create policy "tarifas somente admin" on public.pricing_settings
  for all using (public.is_admin()) with check (public.is_admin());

-- drivers: passageiro vê motoristas aprovados; motorista vê/edita o próprio
-- cadastro, mas não aprova a si mesmo nem altera o próprio saldo.
drop policy if exists "motorista le proprio cadastro" on public.drivers;
create policy "motorista le proprio cadastro" on public.drivers
  for select using (auth.uid() = id or (status = 'approved' and is_online) or public.is_admin());
drop policy if exists "motorista cria proprio cadastro" on public.drivers;
create policy "motorista cria proprio cadastro" on public.drivers
  for insert with check (auth.uid() = id and status = 'pending');
drop policy if exists "motorista atualiza posicao e online" on public.drivers;
create policy "motorista atualiza posicao e online" on public.drivers
  for update using (auth.uid() = id or public.is_admin())
  with check (
    public.is_admin()
    or (auth.uid() = id
        and status = (select status from public.drivers d where d.id = auth.uid())
        and wallet_balance = (select wallet_balance from public.drivers d where d.id = auth.uid()))
  );

-- rides: passageiro cria e vê as suas; motorista aprovado vê corridas
-- searching para aceitar; envolvidos e admin atualizam.
drop policy if exists "passageiro cria e ve suas corridas" on public.rides;
create policy "passageiro cria e ve suas corridas" on public.rides
  for select using (
    auth.uid() = passenger_id or auth.uid() = driver_id or public.is_admin()
    or (status = 'searching' and exists (
      select 1 from public.drivers d
      where d.id = auth.uid() and d.status = 'approved' and d.is_online))
  );
drop policy if exists "passageiro solicita corrida" on public.rides;
create policy "passageiro solicita corrida" on public.rides
  for insert with check (auth.uid() = passenger_id and status = 'searching');
drop policy if exists "envolvidos atualizam corrida" on public.rides;
create policy "envolvidos atualizam corrida" on public.rides
  for update using (
    auth.uid() = passenger_id or auth.uid() = driver_id or public.is_admin()
    or (status = 'searching' and exists (
      select 1 from public.drivers d
      where d.id = auth.uid() and d.status = 'approved' and d.is_online))
  );

-- messages: só passageiro/motorista da corrida (e admin) leem e enviam.
drop policy if exists "chat da corrida" on public.messages;
create policy "chat da corrida" on public.messages
  for select using (
    public.is_admin() or exists (
      select 1 from public.rides r
      where r.id = ride_id
        and (r.passenger_id = auth.uid() or r.driver_id = auth.uid()))
  );
drop policy if exists "envia mensagem na corrida" on public.messages;
create policy "envia mensagem na corrida" on public.messages
  for insert with check (
    sender_id = auth.uid() and exists (
      select 1 from public.rides r
      where r.id = ride_id
        and (r.passenger_id = auth.uid() or r.driver_id = auth.uid()))
  );

-- withdrawals: motorista solicita e vê os próprios; admin aprova/paga.
drop policy if exists "saques proprios" on public.withdrawals;
create policy "saques proprios" on public.withdrawals
  for select using (auth.uid() = driver_id or public.is_admin());
drop policy if exists "motorista solicita saque" on public.withdrawals;
create policy "motorista solicita saque" on public.withdrawals
  for insert with check (auth.uid() = driver_id and status = 'pending');
drop policy if exists "admin processa saque" on public.withdrawals;
create policy "admin processa saque" on public.withdrawals
  for update using (public.is_admin()) with check (public.is_admin());

-- sos_alerts: quem acionou cria e vê; admin vê e resolve.
drop policy if exists "sos proprio" on public.sos_alerts;
create policy "sos proprio" on public.sos_alerts
  for select using (auth.uid() = triggered_by or public.is_admin());
drop policy if exists "aciona sos" on public.sos_alerts;
create policy "aciona sos" on public.sos_alerts
  for insert with check (auth.uid() = triggered_by);
drop policy if exists "admin resolve sos" on public.sos_alerts;
create policy "admin resolve sos" on public.sos_alerts
  for update using (public.is_admin()) with check (public.is_admin());

-- ------------------------------------------------------------------ Realtime
-- (se alguma tabela já estiver na publicação, o erro pode ser ignorado)
do $$
begin
  begin alter publication supabase_realtime add table public.rides; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.messages; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.drivers; exception when duplicate_object then null; end;
end $$;

-- ------------------------------------------- Storage privado de documentos
insert into storage.buckets (id, name, public)
values ('driver-documents', 'driver-documents', false)
on conflict (id) do nothing;

drop policy if exists "motorista envia proprio documento" on storage.objects;
create policy "motorista envia proprio documento" on storage.objects
  for insert with check (
    bucket_id = 'driver-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
drop policy if exists "motorista le proprio documento" on storage.objects;
create policy "motorista le proprio documento" on storage.objects
  for select using (
    bucket_id = 'driver-documents'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );
drop policy if exists "motorista atualiza proprio documento" on storage.objects;
create policy "motorista atualiza proprio documento" on storage.objects
  for update using (
    bucket_id = 'driver-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
