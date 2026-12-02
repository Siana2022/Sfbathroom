-- 0107_fix_multicomercial_duplicado.sql
-- CORRECCIÓN. Una sesión anterior aplicó por error una migración "0037" duplicada
-- (construida sobre una copia muy antigua del repo) que replicaba el modelo multi-comercial
-- que YA existía en 0079 (tabla real profiles_comerciales + función es_mi_comercial).
-- El duplicado creó perfil_comerciales + auth_es_mi_comercial y reescribió 7 políticas RLS
-- para usar su función, dejando producción inconsistente (parte de la app miraba una tabla
-- y parte la otra). Esta migración deshace el duplicado:
--   1) Pasa los enlaces comercial<->perfil a la tabla real profiles_comerciales.
--   2) Restaura las 7 políticas a la función real es_mi_comercial (versiones de 0079 y 0084).
--   3) Elimina la tabla y la función duplicadas.
-- Conserva comerciales.tipo (interno/externo), que sí era nuevo y se quiere mantener.
-- Idempotente y segura también en una base limpia (los pasos guardan con IF EXISTS).

-- 0) columna tipo (se conserva)
alter table public.comerciales add column if not exists tipo text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'comerciales_tipo_chk') then
    alter table public.comerciales add constraint comerciales_tipo_chk
      check (tipo is null or tipo in ('interno','externo'));
  end if;
end $$;

-- 1) migrar enlaces a la tabla real (solo si existe el duplicado)
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'perfil_comerciales'
  ) then
    -- recomponer la cartera exacta de los perfiles afectados en la tabla real
    delete from public.profiles_comerciales
     where profile_id in (select distinct perfil_id from public.perfil_comerciales);
    insert into public.profiles_comerciales (profile_id, comercial_id)
    select perfil_id, comercial_id from public.perfil_comerciales
    on conflict do nothing;
  end if;
end $$;

-- 2) restaurar las 7 políticas a es_mi_comercial (6 de 0079, pedido_lineas de 0084)
drop policy if exists clientes_select on public.clientes;
create policy clientes_select on public.clientes for select using (
  public.auth_role() in ('admin','direccion','financiero','lectura')
  or (public.auth_role() = 'comercial' and public.es_mi_comercial(comercial_id))
);

drop policy if exists facturas_select on public.facturas;
create policy facturas_select on public.facturas for select using (
  public.auth_role() in ('admin','direccion','financiero','lectura')
  or (public.auth_role() = 'comercial' and public.es_mi_comercial(comercial_id))
);

drop policy if exists factura_lineas_select on public.factura_lineas;
create policy factura_lineas_select on public.factura_lineas for select using (
  exists (
    select 1 from public.facturas f
    where f.id = factura_lineas.factura_id
      and (
        public.auth_role() in ('admin','direccion','financiero','lectura')
        or (public.auth_role() = 'comercial' and public.es_mi_comercial(f.comercial_id))
      )
  )
);

drop policy if exists pedidos_select on public.pedidos;
create policy pedidos_select on public.pedidos for select using (
  public.auth_role() in ('admin','direccion','financiero','lectura','administracion','almacen')
  or (
    public.auth_role() = 'comercial'
    and (
      public.es_mi_comercial(comercial_id)
      or cliente_id in (select c.id from public.clientes c where public.es_mi_comercial(c.comercial_id))
    )
  )
);

drop policy if exists pedido_lineas_select on public.pedido_lineas;
create policy pedido_lineas_select on public.pedido_lineas for select using (
  exists (
    select 1 from public.pedidos p
    where p.id = pedido_lineas.pedido_id
      and (
        public.auth_role() in ('admin','direccion','financiero','lectura','administracion','almacen')
        or (
          public.auth_role() = 'comercial'
          and (
            public.es_mi_comercial(p.comercial_id)
            or p.cliente_id in (
              select c.id from public.clientes c where public.es_mi_comercial(c.comercial_id)
            )
          )
        )
      )
  )
);

drop policy if exists incidencias_select on public.incidencias;
create policy incidencias_select on public.incidencias for select using (
  public.auth_role() in ('admin','direccion','financiero')
  or (
    public.auth_role() = 'comercial'
    and exists (
      select 1 from public.clientes cl
      where cl.id = incidencias.cliente_id and public.es_mi_comercial(cl.comercial_id)
    )
  )
);

drop policy if exists presupuesto_select on public.presupuesto;
create policy presupuesto_select on public.presupuesto for select using (
  public.auth_role() in ('admin','direccion','financiero','lectura')
  or (public.auth_role() = 'comercial' and public.es_mi_comercial(comercial_id))
);

-- 3) eliminar los duplicados de la "0037" errónea
drop function if exists public.auth_es_mi_comercial(uuid);
drop table if exists public.perfil_comerciales;
