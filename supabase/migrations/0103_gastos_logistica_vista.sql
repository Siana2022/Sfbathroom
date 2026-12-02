-- Gastos de logística: tabla (creada a mano en producción, sin migración) y vista
-- anual que la app esperaba y nunca existió.
--
-- `lib/datos/transporte.ts` consulta `v_coste_transporte_anual` y, si falla, se calla
-- y pinta 0 en total, flete, aduana y transporte interior. De ahí que la cabecera de
-- /transporte saliera a cero mientras las tablas por proveedor sí tenían datos.
--
-- Idempotente.

create table if not exists public.gastos_logistica (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  fecha date not null,
  numero_erp text,
  proveedor_codigo text,
  proveedor_nombre text,
  categoria text,
  base_imponible numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_gastos_logistica_empresa_fecha on public.gastos_logistica (empresa_id, fecha);

alter table public.gastos_logistica enable row level security;

drop policy if exists gastos_logistica_select on public.gastos_logistica;
create policy gastos_logistica_select on public.gastos_logistica for select using (
  public.auth_role() in ('admin', 'direccion', 'financiero', 'lectura', 'administracion', 'almacen')
);

create or replace view public.v_coste_transporte_anual
with (security_invoker = true) as
select empresa_id,
       extract(year from fecha)::int as anio,
       categoria,
       sum(base_imponible) as total_base,
       sum(total) as total_importe
from public.gastos_logistica
group by empresa_id, extract(year from fecha)::int, categoria;

grant select on public.v_coste_transporte_anual to authenticated;
