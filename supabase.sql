-- Screener pre-venta ADL · esquema de Supabase
-- Ejecútalo una vez en Supabase → SQL Editor → New query → Run.

-- 1) Tablas. Cada empresa guarda sus métricas en un JSON (data) para que agregar
--    columnas nuevas al Excel no obligue a cambiar el esquema.
create table if not exists public.empresas (
  id          text primary key,              -- p. ej. "bvcecopetrol" (Full Ticker normalizado)
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.config (
  id          text primary key,              -- "screener"
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- Índices útiles si luego consultas desde SQL
create index if not exists empresas_pais_idx on public.empresas ((data->>'pais'));
create index if not exists empresas_industria_idx on public.empresas ((data->>'industria'));

-- 2) Seguridad: solo usuarios autenticados con correo @avaldigitallabs.com
alter table public.empresas enable row level security;
alter table public.config   enable row level security;

create or replace function public.es_adl()
returns boolean language sql stable as $$
  select coalesce(auth.jwt() ->> 'email', '') ilike '%@avaldigitallabs.com'
$$;

drop policy if exists "ADL lee empresas"       on public.empresas;
drop policy if exists "ADL inserta empresas"   on public.empresas;
drop policy if exists "ADL actualiza empresas" on public.empresas;
drop policy if exists "ADL borra empresas"     on public.empresas;
create policy "ADL lee empresas"       on public.empresas for select to authenticated using (public.es_adl());
create policy "ADL inserta empresas"   on public.empresas for insert to authenticated with check (public.es_adl());
create policy "ADL actualiza empresas" on public.empresas for update to authenticated using (public.es_adl()) with check (public.es_adl());
create policy "ADL borra empresas"     on public.empresas for delete to authenticated using (public.es_adl());

drop policy if exists "ADL lee config"       on public.config;
drop policy if exists "ADL inserta config"   on public.config;
drop policy if exists "ADL actualiza config" on public.config;
create policy "ADL lee config"       on public.config for select to authenticated using (public.es_adl());
create policy "ADL inserta config"   on public.config for insert to authenticated with check (public.es_adl());
create policy "ADL actualiza config" on public.config for update to authenticated using (public.es_adl()) with check (public.es_adl());

-- 3) Tiempo real: la página se refresca sola cuando alguien importa datos o cambia la configuración
do $$ begin
  alter publication supabase_realtime add table public.empresas;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.config;
exception when duplicate_object then null; end $$;

-- Consulta de ejemplo (en el SQL Editor):
-- select id, data->>'nombre' as empresa, data->>'pais' as pais, (data->>'market_cap_usd_m')::numeric as mcap
-- from public.empresas order by mcap desc nulls last limit 20;
