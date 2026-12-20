-- Rydo Corridas — schema Supabase (Postgres + Auth + Realtime + Storage)
-- Rode no SQL Editor do seu projeto Supabase. Depois copie URL e chave
-- publicável (anon/publishable) para .env — nunca use service_role no app.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  phone text,
  role text not null default 'passenger' check (role in ('passenger','driver','admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.drivers (
  id uuid primary key references public.profiles(id) on delete cascade,
  cnh_number text not null,
  cnh_category text not null,
  cnh_expires date not null,
  vehicle_model text not null,
  vehicle_plate text not null,
  vehicle_year int not null,
  document_url text,               -- foto da CNH no Storage (bucket privado)
  background_check_ok boolean not null default false,
  status text not null default 'pending' check (status in ('pending','approved','rejected','suspended')),
  rating numeric(3,2) not null default 5.0,
  is_online boolean not null default false,
  lat double precision,
  lng double precision,
  location_updated_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.rides (
  id uuid primary key default gen_random_uuid(),
  passenger_id uuid not null references public.profiles(id),
  driver_id uuid references public.drivers(id),
  origin_name text not null,
  origin_lat double precision not null,
  origin_lng double precision not null,
  dest_name text not null,
  dest_lat double precision not null,
  dest_lng double precision not null,
  category text not null default 'pop',
  distance_km numeric(8,2),
  price_brl numeric(10,2),
  status text not null default 'requested'
    check (status in ('requested','accepted','arriving','in_progress','completed','cancelled')),
  payment_method text not null default 'pix' check (payment_method in ('pix','card','cash')),
  payment_status text not null default 'pending'
    check (payment_status in ('pending','paid','failed','refunded')),
  passenger_rating int check (passenger_rating between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists rides_status_idx on public.rides(status, created_at desc);
create index if not exists drivers_online_idx on public.drivers(is_online, status);

alter table public.profiles enable row level security;
alter table public.drivers enable row level security;
alter table public.rides enable row level security;

create policy "perfil proprio" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

create policy "motorista le proprio cadastro" on public.drivers
  for select using (auth.uid() = id or status = 'approved');
create policy "motorista cria/atualiza proprio cadastro" on public.drivers
  for insert with check (auth.uid() = id);
create policy "motorista atualiza posicao e online" on public.drivers
  for update using (auth.uid() = id)
  with check (auth.uid() = id and status = (select status from public.drivers d where d.id = auth.uid()));

create policy "passageiro cria e ve suas corridas" on public.rides
  for select using (auth.uid() = passenger_id or auth.uid() = driver_id
    or (status = 'requested' and exists (select 1 from public.drivers d where d.id = auth.uid() and d.status = 'approved')));
create policy "passageiro solicita corrida" on public.rides
  for insert with check (auth.uid() = passenger_id);
create policy "envolvidos atualizam corrida" on public.rides
  for update using (auth.uid() = passenger_id or auth.uid() = driver_id
    or (status = 'requested' and exists (select 1 from public.drivers d where d.id = auth.uid() and d.status = 'approved')));

-- Realtime: status da corrida e posição dos motoristas
alter publication supabase_realtime add table public.rides;
alter publication supabase_realtime add table public.drivers;

-- Storage privado para documentos (CNH etc.): crie o bucket "driver-documents"
-- como privado no painel e libere upload apenas ao próprio motorista.
insert into storage.buckets (id, name, public)
values ('driver-documents', 'driver-documents', false)
on conflict (id) do nothing;

create policy "motorista envia proprio documento" on storage.objects
  for insert with check (bucket_id = 'driver-documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "motorista le proprio documento" on storage.objects
  for select using (bucket_id = 'driver-documents' and (storage.foldername(name))[1] = auth.uid()::text);
