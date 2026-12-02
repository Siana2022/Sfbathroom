-- 0108_reclamaciones.sql
-- Nueva sección "Reclamaciones": panel que sustituye el Excel del PC. Lo rellenan a mano
-- comerciales y admin; en una fase posterior se alimentará leyendo el buzón incidencias@.
--
-- Decisiones del cliente (2-dic-2026):
--   - Reclamaciones de las 3 empresas (SF/FUX/DOT), con empresa_id.
--   - Visibles para TODOS los comerciales + admin (no acotado por cartera).
--   - "Situación" y "Decisión" en texto libre.
--   - Nº de reclamación autopropuesto pero editable (ej. FUX-2026-001).
--
-- Idempotente. (Ya aplicada en producción el 2-dic-2026; se registra en el repo con este
-- número por continuar la secuencia real de origin/main.)

-- ---------- 1. tabla ----------
create table if not exists public.reclamaciones (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id),
  num_reclamacion text,                 -- Nº reclamación FUXSABANY (autopropuesto, editable)
  cliente_id uuid references public.clientes(id),
  cliente_nombre text,                  -- respaldo / texto libre (correos sin match)
  num_reclamacion_cliente text,
  situacion text,                       -- texto libre
  codigo text,                          -- referencia del producto
  articulo_id uuid references public.articulos(id),
  producto text,
  motivo text,
  foto_path text,                       -- ruta en el bucket 'reclamaciones' (privado)
  decision text,                        -- texto libre
  cantidad numeric,
  reposicion_abono text,                -- "Reposición/ABONO en Fra. Nº"
  fecha date default current_date,
  origen text not null default 'manual',-- 'manual' | 'email' (para la fase 2)
  creado_por uuid references public.profiles(id) default auth.uid(),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create index if not exists reclamaciones_empresa_idx on public.reclamaciones (empresa_id, fecha desc);
create index if not exists reclamaciones_cliente_idx on public.reclamaciones (cliente_id);

-- actualizado_en automático
create or replace function public.reclamaciones_touch()
returns trigger language plpgsql as $$
begin
  new.actualizado_en = now();
  return new;
end $$;

drop trigger if exists reclamaciones_set_touch on public.reclamaciones;
create trigger reclamaciones_set_touch
  before update on public.reclamaciones
  for each row execute function public.reclamaciones_touch();

-- ---------- 2. RLS ----------
alter table public.reclamaciones enable row level security;

-- lectura: admin, dirección y comerciales (todas; no por cartera)
drop policy if exists reclamaciones_select on public.reclamaciones;
create policy reclamaciones_select on public.reclamaciones for select using (
  public.auth_role() in ('admin','direccion','comercial')
);

-- alta/edición: admin, dirección y comerciales
drop policy if exists reclamaciones_insert on public.reclamaciones;
create policy reclamaciones_insert on public.reclamaciones for insert with check (
  public.auth_role() in ('admin','direccion','comercial')
);
drop policy if exists reclamaciones_update on public.reclamaciones;
create policy reclamaciones_update on public.reclamaciones for update using (
  public.auth_role() in ('admin','direccion','comercial')
) with check (
  public.auth_role() in ('admin','direccion','comercial')
);

-- borrado: solo admin/dirección
drop policy if exists reclamaciones_delete on public.reclamaciones;
create policy reclamaciones_delete on public.reclamaciones for delete using (
  public.auth_role() in ('admin','direccion')
);

-- ---------- 3. numeración autopropuesta ----------
-- Devuelve el siguiente nº por empresa y año: {CODIGO}-{AÑO}-{NNN}
create or replace function public.siguiente_num_reclamacion(p_empresa uuid)
returns text
language plpgsql
security definer
stable
as $$
declare
  v_cod text;
  v_anio text := to_char(now(), 'YYYY');
  v_pref text;
  v_n int;
begin
  select codigo into v_cod from public.empresas where id = p_empresa;
  if v_cod is null then v_cod := 'REC'; end if;
  v_pref := v_cod || '-' || v_anio || '-';
  select coalesce(max((substring(num_reclamacion from '(\d+)$'))::int), 0) + 1
    into v_n
  from public.reclamaciones
  where empresa_id = p_empresa
    and num_reclamacion like v_pref || '%';
  return v_pref || lpad(v_n::text, 3, '0');
end $$;

revoke execute on function public.siguiente_num_reclamacion(uuid) from public, anon;
grant execute on function public.siguiente_num_reclamacion(uuid) to authenticated;

-- ---------- 4. bucket de fotos (privado) ----------
insert into storage.buckets (id, name, public)
values ('reclamaciones', 'reclamaciones', false)
on conflict (id) do nothing;

-- subir: admin/dirección/comercial
drop policy if exists reclam_fotos_subir on storage.objects;
create policy reclam_fotos_subir on storage.objects for insert to authenticated with check (
  bucket_id = 'reclamaciones' and public.auth_role() in ('admin','direccion','comercial')
);
-- ver: admin/dirección/comercial (el bucket es privado; se sirven URLs firmadas)
drop policy if exists reclam_fotos_ver on storage.objects;
create policy reclam_fotos_ver on storage.objects for select to authenticated using (
  bucket_id = 'reclamaciones' and public.auth_role() in ('admin','direccion','comercial')
);
-- reemplazar/borrar: admin/dirección
drop policy if exists reclam_fotos_editar on storage.objects;
create policy reclam_fotos_editar on storage.objects for update to authenticated using (
  bucket_id = 'reclamaciones' and public.auth_role() in ('admin','direccion')
);
drop policy if exists reclam_fotos_borrar on storage.objects;
create policy reclam_fotos_borrar on storage.objects for delete to authenticated using (
  bucket_id = 'reclamaciones' and public.auth_role() in ('admin','direccion')
);
