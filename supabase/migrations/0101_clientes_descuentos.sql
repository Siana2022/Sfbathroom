-- Descuentos por defecto del cliente (A3ERP `__CLIENTES.DESC1..DESC4`).
--
-- Las tablas DESCUENT/DESCUENTESP no son por cliente: DESCUENT está vacía en SF y
-- FUX, y en DOT tiene 74 reglas por familia de artículo y familia de cliente.
--
-- Idempotente.

alter table public.clientes add column if not exists descuento_1 numeric(6,2);
alter table public.clientes add column if not exists descuento_2 numeric(6,2);
alter table public.clientes add column if not exists descuento_3 numeric(6,2);
alter table public.clientes add column if not exists descuento_4 numeric(6,2);

comment on column public.clientes.descuento_1 is 'Descuento 1 por defecto del cliente (A3ERP DESC1).';

create or replace function public.actualizar_clientes_credito(p_codigo_empresa text, p_filas jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_empresa uuid;
  v_n integer := 0;
begin
  select id into v_empresa from public.empresas where codigo = p_codigo_empresa;
  if v_empresa is null then
    raise exception 'empresa no encontrada: %', p_codigo_empresa;
  end if;

  update public.clientes c
  set forma_pago = x.forma_pago,
      forma_pago_codigo = x.forma_pago_codigo,
      documento_pago = x.documento_pago,
      tarifa_codigo = x.tarifa_codigo,
      dias_pago = x.dias_pago,
      riesgo_concedido = x.riesgo_concedido,
      riesgo_actual = x.riesgo_actual,
      observaciones = coalesce(x.observaciones, c.observaciones),
      descuento_1 = coalesce(x.descuento_1, c.descuento_1),
      descuento_2 = coalesce(x.descuento_2, c.descuento_2),
      descuento_3 = coalesce(x.descuento_3, c.descuento_3),
      descuento_4 = coalesce(x.descuento_4, c.descuento_4)
  from jsonb_to_recordset(coalesce(p_filas, '[]'::jsonb)) as x(
    codigo text,
    forma_pago text,
    forma_pago_codigo text,
    documento_pago text,
    tarifa_codigo text,
    dias_pago integer,
    riesgo_concedido numeric,
    riesgo_actual numeric,
    observaciones text,
    descuento_1 numeric,
    descuento_2 numeric,
    descuento_3 numeric,
    descuento_4 numeric
  )
  where c.empresa_id = v_empresa and btrim(c.codigo_erp) = btrim(x.codigo);

  get diagnostics v_n = row_count;
  return jsonb_build_object('actualizados', v_n);
end;
$$;

revoke execute on function public.actualizar_clientes_credito(text, jsonb) from public, anon, authenticated;
grant execute on function public.actualizar_clientes_credito(text, jsonb) to service_role;
