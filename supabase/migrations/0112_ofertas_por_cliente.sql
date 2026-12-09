-- Un comercial debe ver sus ofertas y también las de SUS CLIENTES, aunque la
-- oferta la haya hecho otro comercial (por ejemplo, al cambiar de cartera).
--
-- Idempotente.

drop policy if exists ofertas_select on public.ofertas;
create policy ofertas_select on public.ofertas for select using (
  public.auth_role() in ('admin', 'direccion', 'financiero', 'lectura')
  or (
    public.auth_role() = 'comercial'
    and (
      public.es_mi_comercial(comercial_id)
      or exists (
        select 1 from public.clientes c
        where c.id = ofertas.cliente_id
          and public.es_mi_comercial(c.comercial_id)
      )
    )
  )
);

drop policy if exists oferta_lineas_select on public.oferta_lineas;
create policy oferta_lineas_select on public.oferta_lineas for select using (
  exists (
    select 1 from public.ofertas o
    where o.id = oferta_lineas.oferta_id
      and (
        public.auth_role() in ('admin', 'direccion', 'financiero', 'lectura')
        or (
          public.auth_role() = 'comercial'
          and (
            public.es_mi_comercial(o.comercial_id)
            or exists (
              select 1 from public.clientes c
              where c.id = o.cliente_id
                and public.es_mi_comercial(c.comercial_id)
            )
          )
        )
      )
  )
);
