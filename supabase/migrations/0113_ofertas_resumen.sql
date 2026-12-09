-- Resumen de ofertas calculado en Postgres.
--
-- Antes la app descargaba TODAS las ofertas del año (miles de filas) para contar y
-- sumar en JavaScript: era lo que hacía lenta /pedidos. Esta función devuelve solo
-- los totales por grupo.
--
-- Es `security invoker`: la RLS de `ofertas` se aplica igual que en un select normal.
--
-- Idempotente.

create or replace function public.ofertas_resumen(
  p_anio integer,
  p_codigos text[] default null,
  p_comercial uuid default null
)
returns jsonb
language sql
stable
as $$
  with base as (
    select
      o.total,
      case
        when upper(coalesce(o.estado, '')) = 'RE'
          or upper(coalesce(o.situacion, '')) like '%RECHAZ%' then 'rechazada'
        when upper(coalesce(o.situacion, '')) like '%ANULAD%' then 'anulada'
        when upper(coalesce(o.situacion, '')) like '%SERVID%' then 'servida'
        when upper(coalesce(o.estado, '')) = 'AC' then 'aceptada'
        else 'pendiente'
      end as grupo
    from public.ofertas o
    join public.empresas e on e.id = o.empresa_id
    where extract(year from o.fecha) = p_anio
      and (p_codigos is null or e.codigo = any (p_codigos))
      and (p_comercial is null or o.comercial_id = p_comercial)
  )
  select coalesce(
    jsonb_object_agg(grupo, jsonb_build_object('n', n, 'importe', importe)),
    '{}'::jsonb
  )
  from (
    select grupo, count(*) as n, coalesce(sum(total), 0) as importe
    from base
    group by grupo
  ) s;
$$;

grant execute on function public.ofertas_resumen(integer, text[], uuid) to authenticated;
