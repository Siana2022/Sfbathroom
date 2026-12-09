-- Módulo de OFERTAS (presupuestos de A3ERP: CABEOFEV + LINEOFER).
--
-- Se cargan por ingesta con service role; la app solo lee.
-- El comercial ve únicamente las suyas (es_mi_comercial); dirección y admin, todas.
--
-- Idempotente.

create table if not exists public.ofertas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  id_erp numeric not null,
  numero text,
  serie text,
  fecha date,
  caducidad date,
  codigo_cliente text,
  nombre_cliente text,
  cliente_id uuid references public.clientes(id) on delete set null,
  codigo_comercial text,
  comercial_id uuid references public.comerciales(id) on delete set null,
  estado text,
  situacion text,
  base numeric(14,2),
  total numeric(14,2),
  total_documento numeric(14,2),
  moneda text,
  observaciones text,
  actualizado_en timestamptz not null default now(),
  unique (empresa_id, id_erp)
);

create index if not exists ofertas_empresa_fecha_idx on public.ofertas (empresa_id, fecha desc);
create index if not exists ofertas_comercial_idx on public.ofertas (comercial_id);
create index if not exists ofertas_cliente_idx on public.ofertas (cliente_id);

create table if not exists public.oferta_lineas (
  id bigserial primary key,
  oferta_id uuid not null references public.ofertas(id) on delete cascade,
  numero_linea int,
  codigo_articulo text,
  descripcion text,
  cantidad numeric(14,3),
  precio numeric(14,4),
  descuento numeric(6,2),
  base numeric(14,2),
  importe numeric(14,2)
);

create index if not exists oferta_lineas_oferta_idx on public.oferta_lineas (oferta_id);

alter table public.ofertas enable row level security;
alter table public.oferta_lineas enable row level security;

drop policy if exists ofertas_select on public.ofertas;
create policy ofertas_select on public.ofertas for select using (
  public.auth_role() in ('admin', 'direccion', 'financiero', 'lectura')
  or (public.auth_role() = 'comercial' and public.es_mi_comercial(comercial_id))
);

drop policy if exists oferta_lineas_select on public.oferta_lineas;
create policy oferta_lineas_select on public.oferta_lineas for select using (
  exists (
    select 1 from public.ofertas o
    where o.id = oferta_lineas.oferta_id
      and (
        public.auth_role() in ('admin', 'direccion', 'financiero', 'lectura')
        or (public.auth_role() = 'comercial' and public.es_mi_comercial(o.comercial_id))
      )
  )
);
