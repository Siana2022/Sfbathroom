-- Cierre de agujeros de permisos detectados en la revisión.
--
-- 1) Las RPC de ingesta solo hacían GRANT a service_role, pero en Postgres EXECUTE
--    nace concedido a PUBLIC y Supabase añade anon/authenticated: cualquier usuario
--    podía ejecutarlas por PostgREST (borrar y recargar facturas, pisar costes...).
-- 2) `profiles_self_update_datos` congelaba el rol pero no la cartera: un comercial
--    podía cambiarse el `comercial_id` y ver la cartera de otro.
-- 3) Costes (lotes, stock en mar), resúmenes ejecutivos y alertas generadas eran
--    legibles por cualquier autenticado, incluido el rol comercial.
--
-- Idempotente.

do $$
declare
  f record;
  funciones text[] := array[
    'cargar_ventas', 'aplicar_ventas', 'aplicar_articulos_maestros',
    'insertar_cobros_cartera', 'limpiar_cobros_cartera',
    'reemplazar_lineas_pedido', 'reemplazar_lotes_coste', 'reemplazar_marcas_articulos',
    'reemplazar_stock_en_mar', 'reemplazar_stock_almacen',
    'insertar_tarifas', 'insertar_precios_especiales', 'limpiar_tarifas',
    'actualizar_clientes_credito', 'actualizar_entrega_pedidos',
    'enlazar_fechas_pedido', 'enlazar_fechas_pedido_por_id',
    'aplicar_gastos_logistica', 'refresh_mv_perf'
    -- `admin_listar_usuarios` y `admin_columnas_tabla` se quedan con execute para
    -- authenticated: las usa /admin y /datos, y ya filtran por rol dentro.
  ];
begin
  for f in
    select p.oid::regprocedure as firma
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any(funciones)
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.firma);
    execute format('grant execute on function %s to service_role', f.firma);
  end loop;
end $$;

-- El rol y la cartera solo los cambia un administrador (o el service_role).
create or replace function public.proteger_perfil()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role or new.comercial_id is distinct from old.comercial_id then
    if public.auth_role() <> 'admin' and coalesce(auth.role(), '') <> 'service_role' then
      raise exception 'Solo un administrador puede cambiar el rol o la cartera de un usuario';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_proteger_perfil on public.profiles;
create trigger trg_proteger_perfil
  before update on public.profiles
  for each row execute function public.proteger_perfil();

-- Costes y stock en mar: fuera del alcance del comercial y de lectura.
drop policy if exists lotes_coste_select on public.lotes_coste;
create policy lotes_coste_select on public.lotes_coste for select using (
  public.auth_role() in ('admin', 'direccion', 'financiero', 'administracion', 'almacen')
);

drop policy if exists stock_en_mar_select on public.stock_en_mar;
create policy stock_en_mar_select on public.stock_en_mar for select using (
  public.auth_role() in ('admin', 'direccion', 'financiero', 'administracion', 'almacen')
);

-- Resúmenes ejecutivos y alertas generales: tampoco para el comercial.
drop policy if exists resumen_select_autenticados on public.resumenes;
create policy resumen_select_autenticados on public.resumenes for select using (
  public.auth_role() in ('admin', 'direccion', 'financiero', 'lectura', 'administracion')
);

drop policy if exists alertas_generadas_select on public.alertas_generadas;
create policy alertas_generadas_select on public.alertas_generadas for select using (
  public.auth_role() in ('admin', 'direccion', 'financiero', 'lectura', 'administracion')
);
