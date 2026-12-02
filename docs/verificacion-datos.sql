-- Comprobaciones de datos para contrastar lo que muestra la app con A3ERP.
-- Solo lectura. Ejecutar en Supabase > SQL Editor y comparar con las pantallas.

-- 1) Facturación neta por empresa y año (lo que debe salir en /facturacion).
--    Ojo: los abonos restan.
select e.codigo,
       extract(year from f.fecha)::int as anio,
       count(*) as documentos,
       round(sum(case when f.tipo_documento = 'abono'
                      then -abs(coalesce(f.base_imponible, 0))
                      else abs(coalesce(f.base_imponible, 0)) end)::numeric, 2) as neta
from public.facturas f
join public.empresas e on e.id = f.empresa_id
where f.fecha >= '2024-01-01'
group by e.codigo, extract(year from f.fecha)
order by anio desc, e.codigo;

-- 2) Facturas cuya cabecera no cuadra con la suma de sus líneas (más de 1 €).
--    Debe salir 0 (o muy pocas, por descuentos de pie/portes).
select count(*) as facturas_descuaadradas
from (
  select f.id
  from public.facturas f
  join public.factura_lineas l on l.factura_id = f.id
  group by f.id, f.base_imponible
  having abs(coalesce(f.base_imponible, 0) - sum(l.importe)) > 1
) x;

-- 3) Pedidos pendientes por empresa (deben ser 27 SF, 18 FUX, 57 DOT a 2 dic 2026).
select e.codigo,
       count(*) as pendientes,
       round(sum(coalesce(p.importe, 0))::numeric, 2) as importe
from public.pedidos p
join public.empresas e on e.id = p.empresa_id
where p.estado = 'pendiente'
group by e.codigo
order by e.codigo;

-- 4) Clientes duplicados dentro de la misma empresa.
select empresa_id, btrim(codigo_erp) as codigo, count(*) as veces
from public.clientes
group by empresa_id, btrim(codigo_erp)
having count(*) > 1;

-- 5) Clientes sin comercial asignado (no aparecen en ningún comercial).
select e.codigo, count(*) as sin_comercial
from public.clientes c
join public.empresas e on e.id = c.empresa_id
where c.comercial_id is null
group by e.codigo
order by e.codigo;

-- 6) Facturas sin cliente enlazado (no entran en la ficha de nadie).
select e.codigo, count(*) as sin_cliente
from public.facturas f
join public.empresas e on e.id = f.empresa_id
where f.cliente_id is null
group by e.codigo
order by e.codigo;

-- 7) Objetivo asignado frente a facturación por comercial y año.
select c.nombre as comercial,
       o.anio,
       o.importe as objetivo,
       round(coalesce(sum(case when f.tipo_documento = 'abono'
                              then -abs(coalesce(f.base_imponible, 0))
                              else abs(coalesce(f.base_imponible, 0)) end), 0)::numeric, 2) as neta
from public.objetivos_comercial o
join public.comerciales c on c.id = o.comercial_id
left join public.facturas f
  on f.comercial_id = o.comercial_id
 and extract(year from f.fecha) = o.anio
group by c.nombre, o.anio, o.importe
order by o.anio desc, neta desc;
