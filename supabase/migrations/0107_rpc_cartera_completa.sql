-- Las RPC de agregados filtraban por un ÚNICO comercial (`comercial_id = v_com`,
-- donde v_com = auth_comercial_id()), mientras que la RLS ya usa es_mi_comercial().
-- Un comercial con varias carteras (el caso real: una por empresa y por zona) veía
-- solo la cartera «principal»; si esa no tenía facturas, el KPI salía a 0.
--
-- clientes_actividad, clientes_margen y perf_rankings_facturacion ya se corrigieron
-- en la 0079, así que aquí solo van las que faltaban.
--
-- Idempotente.

create or replace function public.perf_facturacion(p_codigo_empresa text, p_anio integer)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_empresa uuid;
  v_prev integer := p_anio - 1;
  v_rol text := public.auth_role();
  v_com uuid := public.auth_comercial_id();
  v_puede_todo boolean;
  v_series jsonb;
  v_neta numeric := 0;
  v_unidades numeric := 0;
  v_nfacturas numeric := 0;
  v_neta_prev numeric := 0;
  v_abonos integer := 0;
  v_top jsonb;
begin
  select id into v_empresa from public.empresas where codigo = p_codigo_empresa;
  if v_empresa is null then
    select id into v_empresa from public.empresas where codigo = 'SF';
  end if;
  v_puede_todo := v_rol in ('admin', 'direccion', 'financiero', 'lectura');

  -- Series + totales desde la materializada, re-agregando por mes/ejercicio con cartera.
  with mv as (
    select mes, ejercicio,
           sum(neta_total) as neta_total,
           sum(n_facturas) as n_facturas,
           sum(unidades)   as unidades
    from public.mv_perf_facturacion_mensual
    where empresa_id = v_empresa
      and ejercicio in (p_anio, v_prev)
      and (v_puede_todo or public.es_mi_comercial(comercial_id))
    group by mes, ejercicio
  ),
  meses as (select generate_series(1, 12) as mes)
  select
    coalesce(jsonb_agg(
      jsonb_build_object(
        'mes', m.mes,
        'neta', coalesce(cur.neta_total, 0),
        'unidades', coalesce(cur.unidades, 0),
        'facturas', coalesce(cur.n_facturas, 0),
        'neta_previo', prev.neta_total
      ) order by m.mes
    ), '[]'::jsonb),
    coalesce(sum(cur.neta_total), 0),
    coalesce(sum(cur.unidades), 0),
    coalesce(sum(cur.n_facturas), 0),
    coalesce(sum(prev.neta_total), 0)
  into v_series, v_neta, v_unidades, v_nfacturas, v_neta_prev
  from meses m
  left join mv cur  on cur.mes = m.mes  and cur.ejercicio = p_anio
  left join mv prev on prev.mes = m.mes and prev.ejercicio = v_prev;

  -- Abonos y notas (tipo <> 'factura') del año en curso, en vivo.
  select count(*) into v_abonos
  from public.facturas f
  where f.empresa_id = v_empresa
    and f.fecha >= make_date(p_anio, 1, 1)
    and f.fecha <= make_date(p_anio, 12, 31)
    and f.tipo_documento <> 'factura'
    and (v_puede_todo or public.es_mi_comercial(f.comercial_id));

  -- Top 5 clientes por neta (todos los tipos) del año en curso, en vivo.
  with tc as (
    select f.cliente_id, sum(f.base_imponible) as neta
    from public.facturas f
    where f.empresa_id = v_empresa
      and f.fecha >= make_date(p_anio, 1, 1)
      and f.fecha <= make_date(p_anio, 12, 31)
      and f.cliente_id is not null
      and (v_puede_todo or public.es_mi_comercial(f.comercial_id))
    group by f.cliente_id
    order by sum(f.base_imponible) desc nulls last
    limit 5
  )
  select coalesce(jsonb_agg(
           jsonb_build_object('id', tc.cliente_id, 'nombre', coalesce(c.nombre, '—'), 'neta', coalesce(tc.neta, 0))
           order by tc.neta desc nulls last
         ), '[]'::jsonb)
  into v_top
  from tc
  left join public.clientes c on c.id = tc.cliente_id;

  return jsonb_build_object(
    'neta', v_neta,
    'unidades', v_unidades,
    'n_facturas', v_nfacturas,
    'abonos_y_notas', v_abonos,
    'neta_previo_total', v_neta_prev,
    'series', v_series,
    'top_clientes', v_top
  );
end;
$$;

create or replace function public.perf_variacion(p_codigo_empresa text, p_anio integer)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_empresa uuid;
  v_prev integer := p_anio - 1;
  v_rol text := public.auth_role();
  v_com uuid := public.auth_comercial_id();
  v_puede_todo boolean;
  v_delta numeric; v_precio numeric; v_resta numeric;
  v_uprev numeric; v_uact numeric; v_vprev numeric;
  v_pmprev numeric; v_volumen numeric; v_mix numeric;
  v_nuevos numeric; v_perdidos_raw numeric; v_existentes numeric;
begin
  select id into v_empresa from public.empresas where codigo = p_codigo_empresa;
  if v_empresa is null then
    select id into v_empresa from public.empresas where codigo = 'SF';
  end if;
  v_puede_todo := v_rol in ('admin', 'direccion', 'financiero', 'lectura');

  create temporary table tmp_lin on commit drop as
  select fl.articulo_id, f.cliente_id,
         (extract(year from f.fecha)::integer = p_anio) as es_actual,
         fl.cantidad::numeric as cantidad,
         fl.base_imponible::numeric as base_imponible
  from public.facturas f
  join public.factura_lineas fl on fl.factura_id = f.id
  where f.empresa_id = v_empresa
    and f.fecha >= make_date(v_prev, 1, 1)
    and f.fecha <= make_date(p_anio, 12, 31)
    and fl.base_imponible is not null
    and fl.base_imponible <> 0
    and (v_puede_todo or public.es_mi_comercial(f.comercial_id));

  -- Agregado por artículo → precio/volumen/mix.
  with art as (
    select articulo_id,
      coalesce(sum(cantidad) filter (where not es_actual), 0) as u0,
      coalesce(sum(cantidad) filter (where es_actual), 0) as u1,
      coalesce(sum(base_imponible) filter (where not es_actual), 0) as v0,
      coalesce(sum(base_imponible) filter (where es_actual), 0) as v1
    from tmp_lin
    where articulo_id is not null
    group by articulo_id
  )
  select
    coalesce(sum(v1 - v0), 0),
    coalesce(sum(((case when u1 > 0 then v1 / u1 else 0 end) - (case when u0 > 0 then v0 / u0 else 0 end)) * u1), 0),
    coalesce(sum((u1 - u0) * (case when u0 > 0 then v0 / u0 else 0 end)), 0),
    coalesce(sum(u0), 0),
    coalesce(sum(u1), 0),
    coalesce(sum(v0), 0)
  into v_delta, v_precio, v_resta, v_uprev, v_uact, v_vprev
  from art;

  v_pmprev := case when v_uprev > 0 then v_vprev / v_uprev else 0 end;
  v_volumen := (v_uact - v_uprev) * v_pmprev;
  v_mix := v_resta - v_volumen;

  -- Agregado por cliente → efecto clientes (nuevos / perdidos / existentes).
  with cli as (
    select cliente_id,
      coalesce(sum(base_imponible) filter (where not es_actual), 0) as prev,
      coalesce(sum(base_imponible) filter (where es_actual), 0) as act
    from tmp_lin
    where cliente_id is not null
    group by cliente_id
  )
  select
    coalesce(sum(act) filter (where prev = 0 and act <> 0), 0),
    coalesce(sum(prev) filter (where act = 0 and prev <> 0), 0),
    coalesce(sum(act - prev) filter (where not (prev = 0 and act <> 0) and not (act = 0 and prev <> 0)), 0)
  into v_nuevos, v_perdidos_raw, v_existentes
  from cli;

  return jsonb_build_object(
    'delta', v_delta,
    'precio', v_precio,
    'volumen', v_volumen,
    'mix', v_mix,
    'efecto_clientes', jsonb_build_object(
      'nuevos', v_nuevos,
      'perdidos', -v_perdidos_raw,
      'existentes', v_existentes
    )
  );
end;
$$;

create or replace function public.ventas_anio(p_codigo_empresa text, p_anio integer)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_empresa uuid;
  v_rol text := public.auth_role();
  v_com uuid := public.auth_comercial_id();
  v_puede_todo boolean;
  v_desde date := make_date(p_anio, 1, 1);
  v_hasta date := make_date(p_anio, 12, 31);
  v_facturas jsonb;
  v_lineas jsonb;
begin
  select id into v_empresa from public.empresas where codigo = p_codigo_empresa;
  if v_empresa is null then
    select id into v_empresa from public.empresas where codigo = 'SF';
  end if;
  v_puede_todo := v_rol in ('admin', 'direccion', 'financiero', 'lectura');

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', f.id,
           'cliente_id', f.cliente_id,
           'comercial_id', f.comercial_id,
           'fecha', f.fecha,
           'tipo_documento', f.tipo_documento,
           'base_imponible', f.base_imponible,
           'total', f.total
         )), '[]'::jsonb)
  into v_facturas
  from public.facturas f
  where f.empresa_id = v_empresa
    and f.fecha >= v_desde and f.fecha <= v_hasta
    and (v_puede_todo or public.es_mi_comercial(f.comercial_id));

  select coalesce(jsonb_agg(jsonb_build_object(
           'factura_id', fl.factura_id,
           'articulo_id', fl.articulo_id,
           'cantidad', fl.cantidad,
           'precio_unitario', fl.precio_unitario,
           'base_imponible', fl.base_imponible,
           'importe', fl.importe,
           'coste_unitario', fl.coste_unitario
         )), '[]'::jsonb)
  into v_lineas
  from public.factura_lineas fl
  join public.facturas f on f.id = fl.factura_id
  where f.empresa_id = v_empresa
    and f.fecha >= v_desde and f.fecha <= v_hasta
    and (v_puede_todo or public.es_mi_comercial(f.comercial_id));

  return jsonb_build_object('facturas', v_facturas, 'lineas', v_lineas);
end;
$$;

create or replace function public.ventas_facturas_rango(
  p_codigo_empresa text,
  p_desde date,
  p_hasta date
)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_empresa uuid;
  v_rol text := public.auth_role();
  v_com uuid := public.auth_comercial_id();
  v_puede_todo boolean;
  v_facturas jsonb;
begin
  select id into v_empresa from public.empresas where codigo = p_codigo_empresa;
  if v_empresa is null then
    select id into v_empresa from public.empresas where codigo = 'SF';
  end if;
  v_puede_todo := v_rol in ('admin', 'direccion', 'financiero', 'lectura');

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', f.id,
           'cliente_id', f.cliente_id,
           'comercial_id', f.comercial_id,
           'fecha', f.fecha,
           'tipo_documento', f.tipo_documento,
           'base_imponible', f.base_imponible,
           'total', f.total,
           'numero_erp', f.numero_erp
         )), '[]'::jsonb)
  into v_facturas
  from public.facturas f
  where f.empresa_id = v_empresa
    and f.fecha >= p_desde and f.fecha <= p_hasta
    and (v_puede_todo or public.es_mi_comercial(f.comercial_id));

  return v_facturas;
end;
$$;

create or replace function public.ventas_filtrado(
  p_codigo_empresa text,
  p_desde date,
  p_hasta date,
  p_cliente uuid default null,
  p_comercial uuid default null,
  p_familia text default null,
  p_marca uuid default null
)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_empresa uuid;
  v_rol text := public.auth_role();
  v_com uuid := public.auth_comercial_id();
  v_puede_todo boolean;
  v_facturas jsonb;
  v_lineas jsonb;
begin
  select id into v_empresa from public.empresas where codigo = p_codigo_empresa;
  if v_empresa is null then
    select id into v_empresa from public.empresas where codigo = 'SF';
  end if;
  v_puede_todo := v_rol in ('admin', 'direccion', 'financiero', 'lectura');

  create temporary table tmp_fact_filtrado on commit drop as
  select f.id, f.cliente_id, f.comercial_id, f.fecha, f.tipo_documento, f.base_imponible, f.total
  from public.facturas f
  where f.empresa_id = v_empresa
    and f.fecha >= p_desde and f.fecha <= p_hasta
    and (v_puede_todo or public.es_mi_comercial(f.comercial_id))
    and (p_cliente is null or f.cliente_id = p_cliente)
    and (p_comercial is null or f.comercial_id = p_comercial)
    and (
      (p_familia is null and p_marca is null)
      or exists (
        select 1
        from public.factura_lineas fl
        join public.articulos a on a.id = fl.articulo_id
        where fl.factura_id = f.id
          and (p_familia is null or a.familia = p_familia)
          and (p_marca is null or public.factura_es_marca(f.id, p_marca))
      )
    );

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id,
           'cliente_id', cliente_id,
           'comercial_id', comercial_id,
           'fecha', fecha,
           'tipo_documento', tipo_documento,
           'base_imponible', base_imponible,
           'total', total
         )), '[]'::jsonb)
  into v_facturas
  from tmp_fact_filtrado;

  select coalesce(jsonb_agg(jsonb_build_object(
           'factura_id', fl.factura_id,
           'articulo_id', fl.articulo_id,
           'cantidad', fl.cantidad,
           'precio_unitario', fl.precio_unitario,
           'base_imponible', fl.base_imponible,
           'importe', fl.importe,
           'coste_unitario', fl.coste_unitario
         )), '[]'::jsonb)
  into v_lineas
  from public.factura_lineas fl
  join tmp_fact_filtrado t on t.id = fl.factura_id;

  return jsonb_build_object('facturas', v_facturas, 'lineas', v_lineas);
end;
$$;

create or replace function public.perf_series_kpis_mensual(
  p_codigo_empresa text,
  p_anio integer,
  p_cliente uuid default null,
  p_comercial uuid default null,
  p_familia text default null,
  p_marca uuid default null
)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_empresa uuid;
  v_prev integer := p_anio - 1;
  v_rol text := public.auth_role();
  v_com uuid := public.auth_comercial_id();
  v_puede_todo boolean;
  v_series jsonb;
begin
  select id into v_empresa from public.empresas where codigo = p_codigo_empresa;
  if v_empresa is null then
    select id into v_empresa from public.empresas where codigo = 'SF';
  end if;
  v_puede_todo := v_rol in ('admin', 'direccion', 'financiero', 'lectura');

  -- Facturas que cumplen el filtro en los dos ejercicios.
  create temporary table tmp_f on commit drop as
  select f.id,
         extract(year from f.fecha)::integer as ejercicio,
         extract(month from f.fecha)::integer as mes,
         f.tipo_documento,
         f.base_imponible
  from public.facturas f
  where f.empresa_id = v_empresa
    and f.fecha >= make_date(v_prev, 1, 1) and f.fecha <= make_date(p_anio, 12, 31)
    and (v_puede_todo or public.es_mi_comercial(f.comercial_id))
    and (p_cliente is null or f.cliente_id = p_cliente)
    and (p_comercial is null or f.comercial_id = p_comercial)
    and (
      (p_familia is null and p_marca is null)
      or exists (
        select 1 from public.factura_lineas fl
        join public.articulos a on a.id = fl.articulo_id
        where fl.factura_id = f.id
          and (p_familia is null or a.familia = p_familia)
          and (p_marca is null or public.factura_es_marca(f.id, p_marca))
      )
    );

  with m as (
    select ejercicio, mes,
           sum(base_imponible) as neta,
           count(*) filter (where tipo_documento = 'factura') as nfact
    from tmp_f group by ejercicio, mes
  ),
  u as (
    select t.ejercicio, t.mes, coalesce(sum(fl.cantidad), 0) as unidades
    from tmp_f t join public.factura_lineas fl on fl.factura_id = t.id
    group by t.ejercicio, t.mes
  ),
  pres as (
    select mes, sum(importe) as imp
    from public.presupuesto
    where empresa_id = v_empresa and ejercicio = p_anio
      and (p_familia is null and p_marca is null)
      and (p_cliente is null or cliente_id = p_cliente)
      and (p_comercial is null or comercial_id = p_comercial)
    group by mes
  ),
  meses as (select generate_series(1, 12) as mes)
  select coalesce(jsonb_agg(jsonb_build_object(
           'mes', meses.mes,
           'neta_cur', coalesce(mc.neta, 0),
           'neta_prev', mp.neta,
           'facturas_cur', coalesce(mc.nfact, 0),
           'facturas_prev', coalesce(mp.nfact, 0),
           'unidades_cur', coalesce(uc.unidades, 0),
           'unidades_prev', coalesce(up.unidades, 0),
           'presupuesto_cur', coalesce(pr.imp, 0)
         ) order by meses.mes), '[]'::jsonb)
  into v_series
  from meses
  left join m mc on mc.mes = meses.mes and mc.ejercicio = p_anio
  left join m mp on mp.mes = meses.mes and mp.ejercicio = v_prev
  left join u uc on uc.mes = meses.mes and uc.ejercicio = p_anio
  left join u up on up.mes = meses.mes and up.ejercicio = v_prev
  left join pres pr on pr.mes = meses.mes;

  return v_series;
end;
$$;
